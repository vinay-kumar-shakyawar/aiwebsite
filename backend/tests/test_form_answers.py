"""Every answer a Meta form or Google Sheet row sent shows on the lead, under its own question."""
from crm import form_answers

ROW = {"id": "123", "created_time": "2026-12-21", "ad_id": "9", "campaign_name": "Dec", "form_name": "F", "platform": "ig", "lead_status": "",
       "what_is_your_budget_for_this_project?": "under_₹2_lakh", "what_do_you_need_help_with?": "Redesign",
       "full_name": "Priya", "phone_number": "p:098201 44518", "email": "priya@x.io", "company_name": "Lumen Labs",
       "job_title": "", "website": "https://lumen.io/my_page", "Preferred time to call": "Evening\nafter 6"}
VALUES = {"full_name": "Priya", "phone": "+919820144518", "email": "priya@x.io", "requirement": "Redesign"}


def test_answers_skip_meta_ids_empty_cells_and_what_is_already_a_field():
    answers = form_answers({"fields": ROW}, VALUES)
    assert [(row["label"], row["value"]) for row in answers] == [
        ("What is your budget for this project?", "under ₹2 lakh"),
        ("Company name", "Lumen Labs"),
        ("Website", "https://lumen.io/my_page"),           # a link keeps its underscores
        ("Preferred time to call", "Evening\nafter 6"),
    ]


def test_no_raw_row_means_no_answers():
    assert form_answers({}, VALUES) == [] and form_answers({"fields": "x"}, VALUES) == []

