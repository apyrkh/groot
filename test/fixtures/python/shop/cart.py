from shop.pricing import TAX_RATE, apply_discount
from shop.shapes import Shape


def total(prices: list[float], rate: float) -> float:
    return sum(apply_discount(p, rate) for p in prices) * (1 + TAX_RATE)


def footprint(shapes: list[Shape]) -> float:
    return sum(s.area() for s in shapes)
