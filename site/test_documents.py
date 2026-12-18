import unittest
from build import validate_step_references


class StepReferenceTests(unittest.TestCase):
    def test_exact_step_and_part(self):
        validate_step_references({'steps': [{'action': 'A', 'response': 'B'}],
                                  'alternatives': [{'at': 'steps.0.action'}],
                                  'failures': [{'at': 'steps.0.response'}]})

    def test_missing_step_is_rejected(self):
        with self.assertRaises(ValueError):
            validate_step_references({'steps': [], 'alternatives': [{'at': 'steps.1.response'}]})

    def test_existing_free_text_drafts_still_load(self):
        validate_step_references({'steps': None, 'alternatives': [{'at': 'Подтверждение'}]})
