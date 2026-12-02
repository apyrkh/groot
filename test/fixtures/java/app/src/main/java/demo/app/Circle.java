package demo.app;

import demo.core.Base;

public class Circle extends Base {
  private final double r;

  public Circle(double r) {
    super("circle");
    this.r = r;
  }

  @Override
  public double area() {
    return Math.PI * r * r;
  }
}
