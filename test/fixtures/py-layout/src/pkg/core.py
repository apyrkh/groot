class Widget:
    """A widget with a size."""

    def size(self) -> int:
        return 1


def make() -> Widget:
    return Widget()
