"""YAML loader/dumper with automatic pure-stdlib fallback when PyYAML is unavailable (e.g. macOS system Python)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

try:
    import yaml as _pyyaml  # type: ignore
except ModuleNotFoundError:
    _pyyaml = None


def _strip_comment(line: str) -> str:
    in_single = False
    in_double = False
    escaped = False
    for i, ch in enumerate(line):
        if escaped:
            escaped = False
            continue
        if ch == "\\" and in_double:
            escaped = True
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double
        elif ch == "#" and not in_single and not in_double:
            if i == 0 or line[i - 1].isspace():
                return line[:i].rstrip()
    return line.rstrip()


def _parse_scalar(token: str) -> Any:
    s = token.strip()
    if s == "" or s in {"null", "~", "None"}:
        return None
    if s == "true":
        return True
    if s == "false":
        return False
    if (s.startswith('"') and s.endswith('"')) or (s.startswith("'") and s.endswith("'")):
        if s.startswith('"'):
            try:
                return json.loads(s)
            except Exception:
                return s[1:-1]
        return s[1:-1]
    if s.startswith("[") and s.endswith("]"):
        inner = s[1:-1].strip()
        if not inner:
            return []
        try:
            parsed_json = json.loads(s)
            if isinstance(parsed_json, list):
                return parsed_json
        except Exception:
            pass
        parts: list[str] = []
        buf: list[str] = []
        in_sq = False
        in_dq = False
        esc = False
        for ch in inner:
            if esc:
                buf.append(ch)
                esc = False
                continue
            if ch == "\\" and in_dq:
                buf.append(ch)
                esc = True
                continue
            if ch == "'" and not in_dq:
                in_sq = not in_sq
                buf.append(ch)
            elif ch == '"' and not in_sq:
                in_dq = not in_dq
                buf.append(ch)
            elif ch == "," and not in_sq and not in_dq:
                parts.append("".join(buf))
                buf = []
            else:
                buf.append(ch)
        if buf:
            parts.append("".join(buf))
        return [_parse_scalar(part) for part in parts]
    if s.startswith("{") and s.endswith("}"):
        try:
            return json.loads(s)
        except Exception:
            return {}
    if re.fullmatch(r"[+-]?\d+", s):
        return int(s)
    if re.fullmatch(r"[+-]?(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?", s):
        return float(s)
    return s


def _stdlib_safe_load(text: str) -> Any:
    raw_lines = text.splitlines()
    lines: list[tuple[int, str]] = []
    i = 0
    while i < len(raw_lines):
        cleaned = _strip_comment(raw_lines[i])
        if not cleaned.strip():
            i += 1
            continue
        indent = len(cleaned) - len(cleaned.lstrip(" "))
        stripped = cleaned.strip()
        # Handle folded/literal block scalars: key: > or key: |
        m_block = re.match(r"^([^:]+):\s*([>|])[-+]?\s*$", stripped)
        if m_block:
            key = m_block.group(1).strip()
            style = m_block.group(2)
            i += 1
            block_parts: list[str] = []
            while i < len(raw_lines):
                raw_next = raw_lines[i]
                if not raw_next.strip():
                    block_parts.append("")
                    i += 1
                    continue
                next_indent = len(raw_next) - len(raw_next.lstrip(" "))
                if next_indent <= indent:
                    break
                block_parts.append(raw_next.strip())
                i += 1
            joined = (" ".join(p for p in block_parts if p) if style == ">" else "\n".join(block_parts)).strip()
            lines.append((indent, f"{key}: {json.dumps(joined, ensure_ascii=False)}"))
            continue
        lines.append((indent, stripped))
        i += 1

    def parse_node(idx: int, min_indent: int) -> tuple[Any, int]:
        if idx >= len(lines):
            return {}, idx
        indent, content = lines[idx]
        if indent < min_indent:
            return None, idx

        if content.startswith("- ") or content == "-":
            arr: list[Any] = []
            while idx < len(lines):
                cur_indent, cur_text = lines[idx]
                if cur_indent != indent or not (cur_text.startswith("- ") or cur_text == "-"):
                    break
                rest = cur_text[2:].strip() if cur_text.startswith("- ") else ""
                idx += 1
                if not rest:
                    child, idx = parse_node(idx, cur_indent + 1)
                    arr.append(child)
                elif ":" in rest and not (rest.startswith('"') or rest.startswith("'")):
                    k, v_str = rest.split(":", 1)
                    item_dict: dict[str, Any] = {}
                    v_str = v_str.strip()
                    if v_str:
                        item_dict[k.strip()] = _parse_scalar(v_str)
                    else:
                        if idx < len(lines) and (
                            lines[idx][0] > cur_indent
                            or (lines[idx][0] == cur_indent + 2 and lines[idx][1].startswith("-"))
                        ):
                            child, idx = parse_node(idx, cur_indent + 1)
                            item_dict[k.strip()] = child
                        else:
                            item_dict[k.strip()] = None
                    if idx < len(lines) and lines[idx][0] > cur_indent:
                        more, idx = parse_node(idx, cur_indent + 1)
                        if isinstance(more, dict):
                            item_dict.update(more)
                    arr.append(item_dict)
                else:
                    arr.append(_parse_scalar(rest))
            return arr, idx

        mapping: dict[str, Any] = {}
        while idx < len(lines):
            cur_indent, cur_text = lines[idx]
            if cur_indent != indent or cur_text.startswith("- ") or cur_text == "-":
                break
            if ":" not in cur_text:
                idx += 1
                continue
            k, v_str = cur_text.split(":", 1)
            key = k.strip().strip('"').strip("'")
            v_str = v_str.strip()
            idx += 1
            if v_str:
                # Join wrapped plain continuation lines (if any)
                cont_parts = [v_str]
                while (
                    idx < len(lines)
                    and lines[idx][0] > cur_indent
                    and not lines[idx][1].startswith("-")
                    and ":" not in lines[idx][1]
                    and not (v_str.startswith('"') and v_str.endswith('"'))
                ):
                    cont_parts.append(lines[idx][1])
                    idx += 1
                joined_val = " ".join(cont_parts) if len(cont_parts) > 1 else v_str
                mapping[key] = _parse_scalar(joined_val)
            else:
                # Support both indented child blocks (> cur_indent) AND YAML indentless sequences (== cur_indent starting with '-')
                if idx < len(lines) and (
                    lines[idx][0] > cur_indent
                    or (lines[idx][0] == cur_indent and (lines[idx][1].startswith("- ") or lines[idx][1] == "-"))
                ):
                    child_min = lines[idx][0]
                    child, idx = parse_node(idx, child_min)
                    mapping[key] = child
                else:
                    mapping[key] = None
        return mapping, idx

    result, _ = parse_node(0, 0)
    return result if result is not None else {}


def _stdlib_dump(data: Any, indent: int = 0) -> str:
    pad = " " * indent
    if isinstance(data, dict):
        out: list[str] = []
        for k, v in data.items():
            if isinstance(v, (dict, list)) and v:
                out.append(f"{pad}{k}:")
                out.append(_stdlib_dump(v, indent + 2))
            elif isinstance(v, list) and not v:
                out.append(f"{pad}{k}: []")
            elif isinstance(v, dict) and not v:
                out.append(f"{pad}{k}: {{}}")
            else:
                out.append(f"{pad}{k}: {_format_scalar(v)}")
        return "\n".join(out)
    if isinstance(data, list):
        out = []
        for item in data:
            if isinstance(item, dict):
                first = True
                for k, v in item.items():
                    prefix = f"{pad}- " if first else f"{pad}  "
                    first = False
                    if isinstance(v, (dict, list)) and v:
                        out.append(f"{prefix}{k}:")
                        out.append(_stdlib_dump(v, indent + 4))
                    else:
                        out.append(f"{prefix}{k}: {_format_scalar(v)}")
            else:
                out.append(f"{pad}- {_format_scalar(item)}")
        return "\n".join(out)
    return f"{pad}{_format_scalar(data)}"


def _format_scalar(val: Any) -> str:
    if val is None:
        return '""'
    if isinstance(val, bool):
        return "true" if val else "false"
    if isinstance(val, (int, float)):
        return str(val)
    return json.dumps(str(val), ensure_ascii=False)


def load_yaml_file(path: Path) -> dict[str, Any]:
    text = path.read_text(encoding="utf-8")
    if _pyyaml is not None:
        data = _pyyaml.safe_load(text)
    else:
        data = _stdlib_safe_load(text)
    if data is None:
        return {}
    if not isinstance(data, dict):
        raise ValueError(f"{path} root must be a YAML mapping.")
    return data


def dump_yaml_file(data: dict[str, Any], path: Path) -> None:
    if _pyyaml is not None:
        rendered = _pyyaml.safe_dump(data, allow_unicode=True, sort_keys=False, width=100000)
    else:
        rendered = _stdlib_dump(data) + "\n"
    path.write_text(rendered, encoding="utf-8")
