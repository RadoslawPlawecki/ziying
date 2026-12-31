from datetime import UTC, datetime, timedelta

from ziying.scheduler import CardState, Rating, ReviewContext, make_scheduler

UTC = UTC
NOW = datetime(2026, 12, 6, 10, 0, tzinfo=UTC)


def ctx(now=NOW, card_id=1, think_ms=None):
    return ReviewContext(now=now, card_id=card_id, think_ms=think_ms, day_start_hour=4, tz=UTC)


def no_fuzz(**extra):
    return make_scheduler("sm2-steps", {"fuzz": 0, **extra})


def days(state: CardState, now=NOW) -> float:
    return state.interval_days


def test_new_card_default_intervals():
    s = make_scheduler()
    pv = s.preview(CardState(), ctx())
    assert pv[Rating.INCORRECT].state == "learning"
    assert pv[Rating.INCORRECT].due_at == NOW + timedelta(minutes=5)
    assert pv[Rating.TOO_HARD].interval_days == 1
    assert pv[Rating.GOOD].interval_days == 1
    assert pv[Rating.TOO_EASY].interval_days == 6
    # Too Hard and Good share an interval on a new card but differ in ease
    assert pv[Rating.TOO_HARD].ease < pv[Rating.GOOD].ease < pv[Rating.TOO_EASY].ease


def test_one_day_card_is_due_at_next_study_day_start():
    s = make_scheduler()
    st = s.apply(CardState(), Rating.GOOD, ctx())
    assert st.due_at == datetime(2026, 12, 7, 4, 0, tzinfo=UTC)


def test_review_before_day_start_belongs_to_previous_day():
    s = make_scheduler()
    early = datetime(2026, 12, 6, 2, 30, tzinfo=UTC)
    st = s.apply(CardState(), Rating.GOOD, ctx(now=early))
    assert st.due_at == datetime(2026, 12, 6, 4, 0, tzinfo=UTC)


def test_good_only_path_is_1_6_13_29_64():
    s = no_fuzz()
    st, now, seen = CardState(), NOW, []
    for _ in range(5):
        st = s.apply(st, Rating.GOOD, ctx(now=now))
        seen.append(st.interval_days)
        now = st.due_at + timedelta(hours=6)  # review on the due day
    assert seen == [1, 6, 13, 29, 64]


def test_review_card_example_from_design_doc():
    s = no_fuzz()
    card = CardState(state="review", interval_days=13, ease=2.2, reps=5, successes=5, due_at=datetime(2026, 12, 6, 4, 0, tzinfo=UTC))
    pv = s.preview(card, ctx())
    assert pv[Rating.TOO_HARD].interval_days == 16
    assert pv[Rating.GOOD].interval_days == 29
    assert pv[Rating.TOO_EASY].interval_days == 37
    assert pv[Rating.TOO_HARD].ease == 2.05
    assert pv[Rating.GOOD].ease == 2.2
    assert pv[Rating.TOO_EASY].ease == 2.35

    lapsed = pv[Rating.INCORRECT]
    assert lapsed.state == "relearning"
    assert lapsed.due_at == NOW + timedelta(minutes=5)
    assert lapsed.ease == 2.0
    assert lapsed.lapses == 1 and lapsed.consecutive_failures == 1
    back = s.apply(lapsed, Rating.GOOD, ctx(now=NOW + timedelta(minutes=6)))
    assert back.state == "review" and back.interval_days == 3  # 13 * 0.2 rounded


def test_incorrect_twice_counts_consecutive_failures_and_good_resets():
    s = no_fuzz()
    st = s.apply(CardState(), Rating.INCORRECT, ctx())
    st = s.apply(st, Rating.INCORRECT, ctx(now=NOW + timedelta(minutes=6)))
    assert st.consecutive_failures == 2 and st.state == "learning"
    st = s.apply(st, Rating.GOOD, ctx(now=NOW + timedelta(minutes=12)))
    assert st.consecutive_failures == 0 and st.state == "review" and st.interval_days == 1


def test_overdue_credit():
    s = no_fuzz()
    card = CardState(state="review", interval_days=13, ease=2.2, reps=5, due_at=datetime(2026, 11, 26, 4, 0, tzinfo=UTC))  # 10 days late
    pv = s.preview(card, ctx())
    assert pv[Rating.GOOD].interval_days == 40  # (13 + 10/2) * 2.2 = 39.6


def test_ease_never_below_minimum():
    s = no_fuzz()
    card = CardState(state="review", interval_days=5, ease=1.35, reps=3)
    st = s.apply(card, Rating.INCORRECT, ctx())
    assert st.ease == 1.3


def test_full_reset_when_lapse_multiplier_zero():
    s = no_fuzz(lapse_multiplier=0)
    card = CardState(state="review", interval_days=100, ease=2.5, reps=9)
    st = s.apply(card, Rating.INCORRECT, ctx())
    st = s.apply(st, Rating.GOOD, ctx(now=NOW + timedelta(minutes=10)))
    assert st.interval_days == 1


def test_preview_equals_apply_with_fuzz_and_buttons_are_ordered():
    s = make_scheduler()
    for cid in range(1, 60):
        card = CardState(state="review", interval_days=8 + cid % 20, ease=1.3 + (cid % 10) / 10, reps=cid)
        c = ctx(card_id=cid)
        pv = s.preview(card, c)
        for r in Rating:
            assert s.apply(card, r, c) == pv[r]
        assert pv[Rating.TOO_HARD].interval_days < pv[Rating.GOOD].interval_days < pv[Rating.TOO_EASY].interval_days


def test_fuzz_stays_within_five_percent():
    s = make_scheduler()
    card = CardState(state="review", interval_days=100, ease=2.0, reps=4)
    for cid in range(200):
        good = s.preview(card, ctx(card_id=cid))[Rating.GOOD].interval_days
        assert 190 <= good <= 210


def test_slow_answer_adjustment_off_by_default_and_works_when_on():
    card = CardState(state="review", interval_days=10, ease=2.0, reps=4)
    assert no_fuzz().apply(card, Rating.GOOD, ctx(think_ms=60_000)).interval_days == 20
    s = no_fuzz(slow_answer_seconds=15)
    assert s.apply(card, Rating.GOOD, ctx(think_ms=60_000)).interval_days == 17  # 20 * 0.85
    assert s.apply(card, Rating.GOOD, ctx(think_ms=5_000)).interval_days == 20


def test_multiple_learning_steps():
    s = no_fuzz(learning_steps_minutes=[5, 30])
    st = s.apply(CardState(), Rating.GOOD, ctx())
    assert st.state == "learning" and st.due_at == NOW + timedelta(minutes=30)
    st = s.apply(st, Rating.GOOD, ctx(now=NOW + timedelta(minutes=31)))
    assert st.state == "review" and st.interval_days == 1


def test_state_json_roundtrip():
    s = make_scheduler()
    st = s.apply(CardState(), Rating.TOO_EASY, ctx())
    assert CardState.from_json(st.to_json()) == st


def test_days_late_count_a_quarter_for_too_hard_and_half_for_good():
    """8 days late with 10 days between: (10 + 8 / 4) * 1.2, (10 + 8 / 2) * 2.2, and 1.3 times Good."""
    card = CardState(
        state="review", interval_days=10, ease=2.2, reps=3, last_reviewed_at=NOW - timedelta(days=18), due_at=datetime(2026, 11, 28, 4, 0, tzinfo=UTC)
    )
    pv = no_fuzz().preview(card, ctx())
    assert [pv[r].interval_days for r in (Rating.TOO_HARD, Rating.GOOD, Rating.TOO_EASY)] == [14, 31, 40]
