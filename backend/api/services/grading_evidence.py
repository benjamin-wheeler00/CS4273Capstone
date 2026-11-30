"""Build citations from real transcript turns rather than model-written timestamps."""

from dataclasses import dataclass
import re


TIME = r"\d+:[0-5]\d(?:\.\d+)?"
TURN = re.compile(rf"^\[({TIME}-{TIME})\]\s+([^:]+):\s*(.+)$")
REFERENCE = re.compile(r"\[T\d{4,}\]")


@dataclass(frozen=True)
class EvidenceTurn:
    timestamp: str
    speaker: str
    text: str


def prepare_evidence(transcript: str) -> tuple[str, dict[str, EvidenceTurn]]:
    """Assign stable request-local IDs to timestamped turns, preserving source text."""
    turns = {}
    lines = []
    for line in transcript.splitlines():
        match = TURN.fullmatch(line.strip())
        if not match:
            lines.append(line)
            continue
        reference = f"[T{len(turns) + 1:04d}]"
        turns[reference] = EvidenceTurn(*match.groups())
        lines.append(f"{reference} {line.strip()}")
    return "\n".join(lines), turns


def verified_reasoning(reasoning: str, code: str, turns: dict[str, EvidenceTurn],
                       exact_reference: str | None = None,
                       question_text: str = "") -> str | None:
    """Validate a bounded citation response and render only source-owned quotes/times.

    Citation existence is checked here; semantic relevance remains the model's task.
    An exact dispatcher match, when available, must be cited for an asked grade.
    """
    if len(reasoning) > 650 or len(reasoning.splitlines()) > 3 or "[-]" in reasoning:
        return None
    # The local model sometimes omits ID brackets or wraps a short explanation.
    # Normalize these harmless variations without accepting additional citations.
    reasoning = " ".join(reasoning.split())
    bare_prefix = re.match(r"^(?:\[?T\d{4,}\]?\s+){1,2}", reasoning)
    if bare_prefix:
        ids = re.findall(r"T\d{4,}", bare_prefix.group())
        reasoning = " ".join(f"[{ref}]" for ref in ids) + " " + reasoning[bare_prefix.end():]
    if reasoning.startswith("NO_EVIDENCE:"):
        explanation = reasoning.removeprefix("NO_EVIDENCE:").strip()
        if code not in {"2", "5"} or (exact_reference and code == "2"):
            return None
        references = []
    else:
        prefix = re.match(r"^(?:\[T\d{4,}\]\s*){1,2}", reasoning)
        if not prefix:
            return None
        references = REFERENCE.findall(prefix.group())
        explanation = reasoning[prefix.end():].strip()
        if len(set(references)) != len(references) or any(ref not in turns for ref in references):
            return None
        if code == "2" or len(references) != (2 if code == "4" else 1):
            return None
        if exact_reference and code in {"1", "3", "4"} and references[0] != exact_reference:
            return None

    # Models describe the decision only; source quotes and times are inserted below.
    if (not explanation or len(explanation.split()) > 55
            or re.search(r"\[|\]|\d+:\d{2}|\bT\d{4,}\b", explanation)):
        return None
    # Accept quoted question wording only if it is actually supplied, never fabricated.
    allowed_quotes = [turns[ref].text.casefold() for ref in references] + [question_text.casefold()]
    for quote in re.findall(r'["“]([^"“”]+)["”]', explanation):
        if not any(quote.casefold() in source for source in allowed_quotes):
            return None
    citations = [
        f'[{turns[ref].timestamp}] {turns[ref].speaker}: "{turns[ref].text}"'
        for ref in references
    ]
    if not citations:
        return f"No supporting transcript turn cited. {explanation}"
    return f"{' '.join(citations)} {explanation}"
