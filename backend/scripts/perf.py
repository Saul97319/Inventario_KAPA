"""Rendimiento con volumen ficticio (sección 12): 10 000 unidades, 100 000 detalles, 100 000 eventos, 10 usuarios.

Crea y elimina la base local `inventario_perf`. Mide la API dentro del proceso: no incluye red ni la
verificación remota del token.   python scripts/perf.py
"""

import os
import statistics
import sys
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))
os.environ["PYTEST_XDIST_WORKER"] = "perf"

import psycopg  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from tests import conftest as c  # noqa: E402

ROUNDS = 6
LOAD = """
SET search_path = inventory_app;
INSERT INTO locations (code, name, type) SELECT 'B'||g, 'Edificio '||g, 'BUILDING' FROM generate_series(1,9) g;
INSERT INTO locations (code, name, type) VALUES ('ALM','Almacén','WAREHOUSE');
INSERT INTO consumables (type_id, brand, part_number, name, minimum_stock)
  SELECT t.id, 'Lexmark', 'PERF'||g, 'Ficticio '||g, 5 FROM generate_series(1,40) g
  JOIN consumable_types t ON t.code = CASE WHEN g%2=0 THEN 'TONER' ELSE 'IMAGING_UNIT' END;
CREATE TEMP TABLE u AS SELECT gen_random_uuid() id, g, 'SN'||lpad(g::text,8,'0') sn FROM generate_series(1,10000) g;
INSERT INTO consumable_units (id, consumable_id, serial_number, capture_method, state, current_location_id, created_by)
  SELECT u.id, k.id, u.sn, 'MANUAL', CASE WHEN g%3=0 THEN 'ISSUED' ELSE 'AVAILABLE' END,
         CASE WHEN g%3=0 THEN b.id ELSE a.id END, p.id
  FROM u JOIN consumables k ON k.part_number = 'PERF'||(1+g%40) JOIN locations b ON b.code='B'||(1+g%9)
  JOIN locations a ON a.code='ALM' CROSS JOIN (SELECT id FROM profiles LIMIT 1) p;
CREATE TEMP TABLE m AS SELECT gen_random_uuid() id, g FROM generate_series(1,10000) g;
INSERT INTO movements (id, movement_type, actor_id, actor_name_snapshot, destination_location_id, occurred_at,
                       idempotency_key, payload_hash)
  SELECT m.id, CASE WHEN g%2=0 THEN 'RECEIPT' ELSE 'ISSUE' END, p.id, 'Perf', a.id,
         now() - (10000-g) * interval '50 minutes', gen_random_uuid(), 'x'
  FROM m JOIN locations a ON a.code='ALM' CROSS JOIN (SELECT id FROM profiles LIMIT 1) p ORDER BY g;
INSERT INTO movement_items (movement_id, unit_id, from_state, to_state, part_number_snapshot,
                            serial_number_snapshot, capture_method)
  SELECT m.id, u.id, NULL, 'AVAILABLE', 'PERF'||(1+u.g%40), u.sn, 'MANUAL'
  FROM m CROSS JOIN generate_series(0,9) i JOIN u ON u.g = 1+((m.g*10+i)%10000);
INSERT INTO audit_events (occurred_at, actor_id, actor_name_snapshot, action, entity_type, outcome, source, message)
  SELECT now() - (100000-g) * interval '5 minutes', p.id, 'Perf', 'RECEIPT_CONFIRMED', 'movement', 'SUCCESS',
         'SYSTEM', 'Ficticio '||g
  FROM generate_series(1,100000) g CROSS JOIN (SELECT id FROM profiles LIMIT 1) p;
ANALYZE;
"""


def main() -> None:
    name = c.DB_NAME
    with psycopg.connect(c.ADMIN_URL, autocommit=True) as root:
        root.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
        root.execute(f"CREATE DATABASE {name}")
        try:
            c.migrate(c.TEST_ADMIN_URL, "upgrade", "head")
            user = uuid.uuid4()
            with psycopg.connect(c.TEST_ADMIN_URL, autocommit=True) as db:
                db.execute(
                    "INSERT INTO inventory_app.profiles (id, display_name, email, role) VALUES (%s,'P','p@x.test','ADMIN')",
                    (user,),
                )
                db.execute(LOAD)
            app = c.create_app()
            app.dependency_overrides[c.get_verifier] = c.FakeVerifier
            app.dependency_overrides[c.get_image_store] = c.FakeStore
            headers = {"Authorization": f"Bearer {user}"}
            with TestClient(app) as client:
                model = client.get("/api/v1/consumables", headers=headers).json()["items"][0]["id"]
                paths = [
                    "/reports/dashboard",
                    "/consumables",
                    "/consumables?q=SN0000123",
                    "/inventory/units?page=100",
                    "/inventory/units/by-serial/SN00005000",
                    "/movements",
                    "/movements?q=SN00005000",
                    f"/movements?consumable_id={model}",
                    "/audit/events",
                    "/audit/events?q=SN00005000",
                ]

                def call(path: str, client: TestClient = client) -> float:
                    start = time.perf_counter()
                    response = client.get(f"/api/v1{path}", headers=headers)
                    assert response.status_code == 200, response.text
                    return (time.perf_counter() - start) * 1000

                print(f"{'consulta':<44}{'p50 ms':>9}{'p95 ms':>9}")
                with ThreadPoolExecutor(10) as pool:
                    for path in paths:
                        times = list(pool.map(call, [path] * 10 * ROUNDS))
                        cut = statistics.quantiles(times, n=20)
                        print(
                            f"{path.replace(model, '…'):<44}{statistics.median(times):>9.0f}{cut[18]:>9.0f}"
                        )
        finally:
            from app.db.session import get_engine

            get_engine().dispose()
            root.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")


main()
