TAX_RATE = 0.2


def apply_discount(price: float, rate: float) -> float:
    """Return the price after a discount."""
    return price * (1 - rate)
