package demo.app;

import demo.core.Shape;

public class Square implements Shape {
  private final double side;

  public Square(double side) {
    this.side = side;
  }

  @Override
  public double area() {
    return side * side;
  }

  @Override
  public String name() {
    return "square";
  }
}
