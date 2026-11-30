// JEP 512: compact source file with an instance main method
import app.*;

String greet(Shape s) {
    return Describe.describe(s);
}

void main() {
    IO.println(greet(new Circle(2)));
    IO.println(new Derived(5).doubled());
}
