from datetime import date, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select

from app.core.errors import invalid
from app.db.session import FactoryDep, ReadSession
from app.modules.audit import service as audit
from app.modules.auth.deps import Exporter, Reader, SettingsDep
from app.modules.catalog import queries as catalog
from app.modules.catalog.models import Consumable
from app.modules.catalog.queries import ConsumableOut
from app.modules.catalog.router import Store
from app.modules.inventory.models import ConsumableUnit
from app.modules.inventory.router import InventorySummary, UnitFilters, inventory_summary, unit_query
from app.modules.locations.router import location_paths
from app.modules.movements import queries as movements
from app.modules.movements.models import MOVEMENT_LABELS, Movement, MovementItem
from app.modules.movements.queries import Filters
from app.modules.movements.schemas import MovementSummary
from app.modules.movements.service import STATE_LABELS
from app.shared.csvexport import csv_response
from app.shared.schemas import ApiModel
from app.shared.timeutil import day_range, format_local

router = APIRouter(prefix="/reports", tags=["Reportes"])


class Flow(ApiModel):
    units: int
    movements: int


class SeriesPoint(ApiModel):
    bucket: date
    received: int
    issued: int


class Dashboard(ApiModel):
    date_from: date
    date_to: date
    granularity: Literal["day", "week"]
    inventory: InventorySummary
    received: Flow
    issued: Flow
    returned: Flow
    series: list[SeriesPoint]
    top_stock: list[ConsumableOut]
    low_stock: list[ConsumableOut]
    recent: list[MovementSummary]


_IN = ("RECEIPT", "OPENING")


@router.get("/dashboard")
def dashboard(
    _: Reader,
    session: ReadSession,
    store: Store,
    settings: SettingsDep,
    date_from: date | None = None,
    date_to: date | None = None,
) -> Dashboard:
    end = date_to or datetime.now(settings.tz).date()
    start = date_from or end - timedelta(days=29)
    lower, upper = day_range(start, end, settings.tz)
    if (end - start).days > 731:
        raise invalid("INVALID_RANGE", "El periodo máximo es de dos años.", "date_from")
    granularity: Literal["day", "week"] = "week" if (end - start).days > 45 else "day"

    # Los movimientos revertidos no representan una entrada o salida efectiva.
    bucket = func.date_trunc(granularity, func.timezone(settings.app_timezone, Movement.occurred_at))
    rows = session.execute(
        select(bucket, Movement.movement_type, func.count(), func.count(Movement.id.distinct()))
        .join(MovementItem, MovementItem.movement_id == Movement.id)
        .where(
            Movement.occurred_at >= lower,
            Movement.occurred_at < upper,
            Movement.movement_type.in_((*_IN, "ISSUE", "RETURN")),
            ~movements.reversed_clause(),
        )
        .group_by(bucket, Movement.movement_type)
    ).all()

    def flow(*kinds: str) -> Flow:
        chosen = [r for r in rows if r[1] in kinds]
        return Flow(units=sum(r[2] for r in chosen), movements=sum(r[3] for r in chosen))

    step = timedelta(days=7 if granularity == "week" else 1)
    first = start - timedelta(days=start.weekday()) if granularity == "week" else start
    points = {}
    while first <= end:
        points[first] = SeriesPoint(bucket=first, received=0, issued=0)
        first += step
    for when, kind, units, _n in rows:
        point = points[when.date()]
        if kind in _IN:
            point.received += units
        elif kind == "ISSUE":
            point.issued += units

    top_query, available = catalog.consumable_query(is_active=True)
    top = session.execute(
        catalog.with_relations(top_query)
        .where(available > 0)
        .order_by(available.desc(), Consumable.name)
        .limit(8)
    ).all()
    alert_query, available = catalog.consumable_query(is_active=True)
    alerts = session.execute(
        catalog.with_relations(alert_query)
        .where(available <= Consumable.minimum_stock)
        .order_by((available - Consumable.minimum_stock), Consumable.name)
        .limit(8)
    ).all()
    recent = movements.summaries(
        session,
        select(Movement, movements.reversed_clause())
        .order_by(Movement.occurred_at.desc(), Movement.folio_number.desc())
        .limit(6),
    )
    return Dashboard(
        date_from=start,
        date_to=end,
        granularity=granularity,
        inventory=inventory_summary(session),
        received=flow(*_IN),
        issued=flow("ISSUE"),
        returned=flow("RETURN"),
        series=list(points.values()),
        top_stock=catalog.to_out(list(top), store),
        low_stock=catalog.to_out(list(alerts), store),
        recent=recent,
    )


def _check_size(total: int, settings: SettingsDep) -> None:
    if total > settings.max_export_rows:
        raise invalid(
            "EXPORT_TOO_LARGE",
            f"Son {total} filas; el máximo es {settings.max_export_rows}. Acota los filtros.",
        )


@router.get("/inventory.csv")
def inventory_csv(
    actor: Exporter, factory: FactoryDep, filters: Annotated[UnitFilters, Depends()], settings: SettingsDep
) -> Response:
    with factory() as session, session.begin():
        query = unit_query(filters)
        total = session.scalar(
            select(func.count()).select_from(query.with_only_columns(ConsumableUnit.id).subquery())
        )
        _check_size(total or 0, settings)
        rows = session.execute(query.order_by(Consumable.part_number, ConsumableUnit.serial_number)).all()
        places = location_paths(session)
        audit.record(
            session,
            actor,
            "REPORT_EXPORTED",
            "report",
            extra={"report": "inventory", "rows": total},
            message=f"Exportó inventario ({total} unidades)",
        )
    return csv_response(
        "inventario.csv",
        ["Categoría", "Número de parte", "Nombre", "Número de serie", "Estado", "Ubicación", "Fecha de alta"],
        (
            [
                t.display_name,
                c.part_number,
                c.name,
                u.serial_number,
                STATE_LABELS[u.state].capitalize(),
                places[u.current_location_id].path if u.current_location_id else "",
                format_local(u.received_at, settings.tz),
            ]
            for u, c, t in rows
        ),
    )


@router.get("/movements.csv")
def movements_csv(actor: Exporter, factory: FactoryDep, filters: Filters, settings: SettingsDep) -> Response:
    """Una fila por unidad movida."""
    with factory() as session, session.begin():
        base = movements.apply_filters(
            select(Movement, MovementItem, Consumable.name)
            .join(MovementItem, MovementItem.movement_id == Movement.id)
            .join(ConsumableUnit, ConsumableUnit.id == MovementItem.unit_id)
            .join(Consumable, Consumable.id == ConsumableUnit.consumable_id),
            filters,
            settings.tz,
        )
        total = session.scalar(
            select(func.count()).select_from(base.with_only_columns(MovementItem.id).subquery())
        )
        _check_size(total or 0, settings)
        rows = session.execute(
            base.order_by(Movement.folio_number.desc(), MovementItem.serial_number_snapshot)
        ).all()
        places = location_paths(session)
        audit.record(
            session,
            actor,
            "REPORT_EXPORTED",
            "report",
            extra={"report": "movements", "rows": total},
            message=f"Exportó movimientos ({total} filas)",
        )

    def place(location_id: object) -> str:
        found = places.get(location_id)  # type: ignore[call-overload]
        return found.path if found else ""

    return csv_response(
        "movimientos.csv",
        [
            "Folio",
            "Fecha y hora",
            "Tipo",
            "Responsable",
            "Origen",
            "Destino",
            "Número de parte",
            "Nombre",
            "Número de serie",
            "Estado anterior",
            "Estado posterior",
            "Ticket",
            "Referencia de entrega",
            "Motivo",
            "Observaciones",
        ],
        (
            [
                m.folio,
                format_local(m.occurred_at, settings.tz),
                MOVEMENT_LABELS[m.movement_type],
                m.actor_name_snapshot,
                place(i.from_location_id),
                place(i.to_location_id),
                i.part_number_snapshot,
                name,
                i.serial_number_snapshot,
                STATE_LABELS[i.from_state].capitalize() if i.from_state else "Nueva",
                STATE_LABELS[i.to_state].capitalize(),
                m.ticket_reference,
                m.delivery_reference,
                m.reason,
                m.notes,
            ]
            for m, i, name in rows
        ),
    )
