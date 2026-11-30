# Builds reusable prompts for AI grading and nature-code classification.

# Standard library
import json
import textwrap
from typing import Dict, Any

# Third party
from pathlib import Path

# Local modules
from api.services.text_handler import json_to_text

NATURE_KEYWORDS_MASTER_PATH = Path("data") / "nature_keywords_master.json"

def _format_question_sequence(questions_dict: Dict[str, Dict[str, Any]]) -> str:
    """Format protocol questions into a compact sequence for the grading prompt."""
    lines = []

    for q_id, q in questions_dict.items():
        # Do not include skipped questions in displayed sequence
        if q.get("Skip_AI_Grading", False):
            continue

        question_id = q.get("Question_ID", q_id)
        question_text = q.get("Question_Text", "").strip()

        condition = q.get("Condition")
        condition_note = f" | Applies only when: {condition}" if condition else ""
        lines.append(f"{len(lines) + 1}. {question_id}: {question_text}{condition_note}")

    return "\n".join(lines)

def get_grading_system_prompt(transcript_text, questions_dict):
    """Build the system prompt used for per-question transcript grading."""
    return (
        f"{GRADING_BASE_PROMPT}\n\n"
        f"CALL TRANSCRIPT:\n{transcript_text}\n\n"
        f"PROTOCOL ORDER (top to bottom; numbers are positions, IDs are identifiers):\n{_format_question_sequence(questions_dict)}"
    )


def get_single_question_prompt(question: Dict[str, Any]) -> str:
    """Provide question metadata; shared grading rules are in the system prompt."""
    fields = (
        ("Parent ID", "Parent_Question_ID"),
        ("Question ID", "Question_ID"),
        ("Text", "Question_Text"),
        ("Allowed Alternatives", "Allowed_Alternatives"),
        ("Condition", "Condition"),
        ("Situation", "Situation"),
        ("Scenario", "Scenario"),
    )
    lines = ["Grade ONLY this question using the supplied transcript and rules:"]
    for label, key in fields:
        value = question.get(key)
        lines.append(f"{label}: {json.dumps(value, ensure_ascii=False)}")
    lines.append(
        "Grade whether the dispatcher ASKED this question, not whether the caller "
        "answered it. Match equivalent wording before choosing a code. Parent ID is "
        "a relationship only; Conditions and Situation apply only to this question. "
        "Null means no extra restriction. If the question is present, [2] is invalid. "
        "Use [1] unless a specific wording error ([3]) or evidenced order error ([4]) applies."
    )
    lines.append(
        "Return [code] followed by one evidence turn ID (two only if needed for order), "
        "then one short explanation of at most 55 words. Use the [T0001]-style IDs "
        "from this transcript, not timestamps or quotes. The backend inserts them. "
        "For [2], use [2] NO_EVIDENCE: followed by the omission explanation."
    )
    return "\n".join(lines)


def get_nature_code_prompt(transcript_path, nature_codes_master):
    """Build the prompt used to classify a transcript into a nature code."""
    # Load transcript text
    transcript_text = json_to_text(file_path=transcript_path)

    # Format nature codes cleanly
    formatted_codes = []

    for code_id, code_data in nature_codes_master.items():
        # Skip case entry
        if str(code_id) == "0":
            continue

        nature_code_name = code_data.get("nature_code_name", "Unknown")
        classification = code_data.get("classification", {})
        keywords = classification.get("keywords", []) or []
        # common_confusions = classification.get("common_confusions", []) or []

        keyword_text = ", ".join(map(str, keywords)) if keywords else "None"

        formatted_codes.append(f"[{code_id}] {nature_code_name}: {keyword_text}")

    nature_codes_text = "\n".join(formatted_codes)
    return (
        f"{NATURE_CODE_PROMPT}\n\n"
        f"AVAILABLE NATURE CODES (ID, name: keywords):\n{nature_codes_text}\n\n"
        f"TRANSCRIPT:\n{transcript_text}"
    )

GRADING_BASE_PROMPT = textwrap.dedent("""
    Grade only the supplied EMS/911 protocol question using the call transcript.
    Evaluate what the dispatcher ASKED, not whether the caller answered, understood,
    cooperated, or provided a complete answer. No caller answer is required for [1].
    Use the whole transcript to find the question, including equivalent wording.
    Use transcript evidence only; do not invent dialogue, requirements, or order rules.

    Choose one grade using this decision process:
    1. Find the dispatcher's question or a meaning-preserving equivalent. Normal
       conversational wording, contractions, introductory words, and pronouns are
       acceptable when they preserve the question's meaning and intent. Allowed
       Alternatives are additional guidance, not an exhaustive list of acceptable wording.
    2. If found: [1] Asked Correctly, unless the actual wording materially changes
       meaning/intent ([3] Asked Incorrectly), or a specific order violation is supported
       by both the supplied sequence and transcript ([4] Not As Scripted).
       A leading, biased, or materially incomplete question can be [3]. Wording errors
       take priority over order errors. An unanswered question is still ASKED.
    3. If not found: [5] Not Applicable ONLY when an explicit Condition for THIS question
       is unmet by transcript evidence; otherwise [6] Obvious only when the caller
       directly and plainly stated the exact answer and the dispatcher appropriately
       did not ask again; otherwise [2] Not Asked. Do not infer an answer for [6].
       Questions are required by default. Redundancy alone does not justify [5].

    Sequence rules:
    - The supplied numbered list gives the order, top to bottom. Do not reorder IDs
      alphabetically, reverse subquestions, or invent a different sequence.
    - Parent ID only identifies a parent; it is not a requirement that siblings must
      come first. In CE_3, CE_3a, CE_3b, CE_3c, asking CE_3a immediately after CE_3
      follows the listed order, not a violation.
    - Do not penalize the current question because another question was omitted,
      unanswered, or inapplicable. Grade each question's own performance.
    - For [4], cite the specific question asked in reversed order, the supplied expected
      order, and timestamped transcript evidence. If you cannot demonstrate a reversal,
      do not invent an order error. Out-of-order questions are [4], never [2].

    Metadata rules:
    - Text specifies what must be asked. Never add gender, age, or answer requirements
      that are not in this question's wording or explicit instructions.
    - Condition, Situation, and Scenario describe only THIS question. A follow-up's
      condition must not be transferred to its parent or another question. For example,
      an age-unknown condition on an approximate-age follow-up does not apply to
      'How old is the patient?'.
    - Null, None, empty fields, and IDs are not additional spoken wording requirements.
      Preserve explicit wording restrictions when they are actually supplied.

    Speaker labels may be wrong. Reinterpret speaker identity only when the exchange
    strongly suggests mislabeling. Do not penalize labeling errors or invent dialogue;
    retain original labels in quotes.

    Examples of grading decisions (illustrations only, NOT transcript evidence):
    - Required: "What's the phone number you're calling from?" Dispatcher asks that
      question; caller does not answer. Grade [1] if in order. Lack of an answer is not [2].
    - Required: "Okay, tell me exactly what happened." Dispatcher: "And can you tell me
      exactly what's happening?" Grade [1] if in order: equivalent request for details.
    - Supplied order: CE_3, CE_3a, CE_3b, CE_3c. Dispatcher asks CE_3 then CE_3a
      "Are you with the patient now?" Grade [1]; CE_3b/CE_3c need not precede CE_3a.
    - Required: "How old is the patient?" Dispatcher asks "How old is the patient?"
      Grade [1] if in order regardless of patient gender or whether the age is known.
    - Required question has no matching utterance, no explicit unmet Condition, and
      no caller-provided obvious answer: [2]. Do not award credit without evidence.

    Consistency check before replying: the code MUST agree with your explanation.
    If you say the dispatcher asked this question or an equivalent, do NOT output [2].
    Choose [1], [3], or [4] based on the rules above. Timestamp formatting problems
    NEVER change whether a question was asked or its grade.

    EVIDENCE AND OUTPUT CONTRACT:
    Transcript turns have IDs such as [T0001]. Cite only IDs present in THIS call.
    For [1], [3], or [4], the FIRST cited turn must contain the actual question or its
    equivalent. Instructions, warnings about future symptoms, and general discussion
    do not establish that a question was asked. For 'Is s/he awake?', cite the actual
    awake/conscious question, NOT 'If he becomes less awake...' or 'Are you ready?'.
    For [6], cite the caller's explicit answer; for [5], cite evidence for the condition
    when available. For [4], cite exactly two turns establishing the order reversal.

    Return exactly ONE line:
    [code] [turn ID] one short explanation, maximum 55 words.
    For order errors only, put a second turn ID immediately after the first.
    If no supporting turn exists for an omitted or inapplicable question, return:
    [code] NO_EVIDENCE: one short explanation, maximum 55 words.
    NO_EVIDENCE is allowed only for [2] or [5]. Never use it for a claimed asked question.
    Do not copy the transcript, list dialogue, include quotes, write timestamps, use
    placeholder timestamps, or output headings. The backend copies the actual timestamps,
    original speaker labels, and exact wording from the cited turns into the justification.
    An ID existing is not enough: its dialogue must directly support THIS question's grade.
    Check the code, cited turn, and explanation agree before replying.
""").strip()

NATURE_CODE_PROMPT = textwrap.dedent("""
    Select exactly one available Nature Code for this EMS/911 transcript.
    Use only explicit transcript evidence and the full event timeline. Prioritize the
    initiating event/root cause over downstream symptoms, even if the cause is clarified
    later: fall then vomiting -> Falls; allergy then breathing difficulty -> Allergic
    Reaction; substance exposure then symptoms -> Hazmat/Inhalation.
    With no clear mechanism, choose the best-fitting symptom code. If causes compete,
    choose the best-supported cause. Keywords guide classification; context and event
    sequence matter more than keyword matches. Give one decisive final classification.

    Output:
    [ID]
    Reasoning:
    - Concise explanation supported by transcript details and/or keywords.
    Possible Confusions:
    - For each of 2-3 plausible alternatives: nature code name, why it could apply,
      and why it is incorrect. Consider symptom/cause confusion, similar categories,
      and overlapping keywords.
""").strip()
