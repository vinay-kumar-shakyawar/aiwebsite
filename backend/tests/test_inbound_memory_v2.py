"""memory_v2 agents have no output variables, so an unknown caller's enquiry is judged from the conversation."""
import sarvam_inbound as inbound


def test_memory_v2_caller_with_a_real_conversation_is_an_enquiry():
    assert inbound.is_enquiry({}, "memory_v2", 12) is True


def test_memory_v2_caller_with_a_few_words_is_not():
    assert inbound.is_enquiry({}, "memory_v2", 4) is False


def test_old_agents_still_need_captured_facts():
    assert inbound.is_enquiry({}, "lead_context_v1", 40) is False
    assert inbound.is_enquiry({"requirement": "2BHK flat"}, "lead_context_v1", 5) is True
    assert inbound.is_enquiry({"not_interested": "true"}, "legacy", 5) is True
