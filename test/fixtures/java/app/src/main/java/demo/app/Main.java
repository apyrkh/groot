package demo.app;

import demo.core.Base;
import demo.core.Shape;
import java.util.List;

public class Main {
  static double total(List<Shape> shapes) {
    double sum = 0;
    for (Shape s : shapes) {
      sum += s.area();
    }
    return sum;
  }

  static boolean isBase(Shape s) {
    return s instanceof Base;
  }

  public static void main(String[] args) {
    List<Shape> shapes = List.of(new Circle(1), new Square(2));
    System.out.println(total(shapes) + " " + isBase(shapes.get(0)));
  }
}
