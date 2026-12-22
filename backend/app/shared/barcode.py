"""Interpretación de etiquetas Lexmark. Contrato compartido con el frontend en
docs/contracts/barcode-cases.json: ambos lados ejecutan los mismos casos."""

import re
from dataclasses import dataclass
from enum import StrEnum

MAX_CODE_LENGTH = 64
_CONTENT = re.compile(rf"[A-Za-z0-9]{{1,{MAX_CODE_LENGTH}}}", re.ASCII)


class CodeKind(StrEnum):
    PART = "PART"
    SERIAL = "SERIAL"


_PREFIX = {"P": CodeKind.PART, "S": CodeKind.SERIAL}


class BarcodeError(ValueError):
    pass


@dataclass(frozen=True)
class ParsedCode:
    kind: CodeKind
    raw: str
    value: str


def normalize_code(value: str) -> str:
    """Valor ya sin prefijo (captura manual). Nunca retira una P o S inicial."""
    trimmed = value.strip()
    if not trimmed:
        raise BarcodeError("El código está vacío.")
    if not _CONTENT.fullmatch(trimmed):
        raise BarcodeError(f"El código solo admite letras y números, hasta {MAX_CODE_LENGTH} caracteres.")
    return trimmed.upper()


def parse_raw(raw: str) -> ParsedCode:
    """Valor bruto leído de una etiqueta, con prefijo P o S."""
    trimmed = raw.strip()
    if not trimmed:
        raise BarcodeError("El código está vacío.")
    kind = _PREFIX.get(trimmed[0].upper())
    if kind is None:
        raise BarcodeError("El código no corresponde a un número de parte (P) ni de serie (S).")
    if len(trimmed) == 1:
        raise BarcodeError("El código solo contiene el prefijo.")
    return ParsedCode(kind=kind, raw=raw, value=normalize_code(trimmed[1:]))
