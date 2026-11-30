package app;

// JEP 511: module import declaration
import module java.base;

public class Describe {
    static final ScopedValue<String> USER = ScopedValue.newInstance();

    public static String describe(Shape s) {
        return switch (s) {
            case Circle c -> "circle " + c.r();
            case Square q -> "square " + q.side();
        };
    }

    public static List<String> all(Collection<Shape> shapes) {
        return shapes.stream().map(Describe::describe).collect(Collectors.toList());
    }
}
