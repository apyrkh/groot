from pkg.core import Widget


def test_size() -> None:
    assert Widget().size() == 1
