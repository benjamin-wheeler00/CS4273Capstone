"""Keep generated justifications short and tied to real transcript citations."""

import contextlib
import io
import unittest
from unittest.mock import patch

from api.services.grading_evidence import prepare_evidence, verified_reasoning
from api.services.ai_grader import ai_grade_per_question


TRANSCRIPT = (
    '[00:48.8-00:49.3] dispatcher: Is he awake?\n'
    '[04:39.6-04:43.2] dispatcher: If he becomes less awake, lay him on his side.'
)


class GradingEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.annotated, self.turns = prepare_evidence(TRANSCRIPT)

    def test_copies_the_cited_turns_timestamp_and_words(self):
        result = verified_reasoning('[T0001] The dispatcher directly asked about wakefulness.', '1', self.turns)
        self.assertEqual(result, '[00:48.8-00:49.3] dispatcher: "Is he awake?" The dispatcher directly asked about wakefulness.')
        self.assertNotIn('04:39.6', result)

    def test_rejects_fabrication_placeholders_and_transcript_dumps(self):
        for reply in (
            '[T9999] The question was asked.',
            '[-] The question was asked.',
            '[00:48.8-00:49.3] The question was asked.',
            '[T0001] At 04:39 the dispatcher asked.',
            '[T0001] "Are you ready?" was asked.',
            '[T0001] First line.\n[T0002] Another line.',
            '[T0001] [T0002] [T0003] Too many turns.',
            '[T0001] [T0002] Two turns for a single asked question.',
            '[T0001] ' + 'word ' * 56,
        ):
            with self.subTest(reply=reply[:60]):
                self.assertIsNone(verified_reasoning(reply, '1', self.turns))

    def test_exact_match_cannot_be_replaced_by_unrelated_turn(self):
        self.assertIsNone(verified_reasoning('[T0002] The question was asked.', '1', self.turns, '[T0001]'))
        self.assertIsNone(verified_reasoning('NO_EVIDENCE: Not asked.', '2', self.turns, '[T0001]'))

    def test_accepts_local_model_wrapping_and_grounded_question_quotes(self):
        result = verified_reasoning(
            'T0001\nThe dispatcher asked "Is he awake?", equivalent to "Is s/he awake?".',
            '1', self.turns, question_text='Is s/he awake?'
        )
        self.assertIsNotNone(result)
        self.assertTrue(result.startswith('[00:48.8-00:49.3]'))

    def test_omission_and_inapplicability_need_no_fabricated_time(self):
        self.assertIsNotNone(verified_reasoning('NO_EVIDENCE: No age question was located.', '2', self.turns))
        self.assertIsNotNone(verified_reasoning('NO_EVIDENCE: The explicit condition does not apply.', '5', self.turns))
        self.assertIsNone(verified_reasoning('NO_EVIDENCE: It was asked.', '1', self.turns))

    def test_order_reversal_requires_two_distinct_real_turns(self):
        self.assertIsNone(verified_reasoning('[T0001] Reversed order.', '4', self.turns))
        self.assertIsNone(verified_reasoning('[T0001] [T0001] Reversed order.', '4', self.turns))
        result = verified_reasoning('[T0001] [T0002] The two questions were reversed.', '4', self.turns)
        self.assertIsNotNone(result)

    def grade(self, replies):
        questions = {'CE_5': {'Question_ID': 'CE_5', 'Question_Text': 'Is he awake?'}}
        with patch('api.services.ai_grader.chat_ollama', side_effect=replies) as chat:
            with contextlib.redirect_stdout(io.StringIO()):
                result = ai_grade_per_question(TRANSCRIPT, questions)
        return result['CE_5'], chat

    def test_retries_unrelated_evidence_and_keeps_correct_grade(self):
        result, chat = self.grade([
            '[1] [T0002] It was asked.',
            '[1] [T0001] The dispatcher directly asked about wakefulness.',
        ])
        self.assertEqual(result['code'], '1')
        self.assertTrue(result['reasoning'].startswith('[00:48.8-00:49.3]'))
        self.assertEqual(chat.call_count, 2)
        self.assertEqual(chat.call_args.kwargs['options']['num_predict'], 240)
        self.assertIn('[T0001]', chat.call_args.args[0][0]['content'])

    def test_invalid_reasoning_does_not_turn_valid_grade_into_na(self):
        result, _ = self.grade(['[1] [-] ' + 'unrelated ' * 100] * 3)
        self.assertEqual(result['code'], '1')
        self.assertIn('could not be verified', result['reasoning'])
        self.assertNotIn('[-]', result['reasoning'])

    def test_retry_cannot_silently_change_the_selected_grade(self):
        result, _ = self.grade([
            '[1] [-] Bad justification.',
            '[2] NO_EVIDENCE: Not asked.',
            '[1] [T0001] The dispatcher directly asked about wakefulness.',
        ])
        self.assertEqual(result['code'], '1')
        self.assertIn('Is he awake?', result['reasoning'])


if __name__ == '__main__':
    unittest.main()
