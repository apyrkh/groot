package app;

// JEP 513: statements before super(...)
public class Derived extends Base {
    public Derived(int raw) {
        if (raw < 0) {
            throw new IllegalArgumentException("negative");
        }
        int fixed = Math.min(raw, 100);
        super(fixed);
    }

    public int doubled() {
        return size * 2;
    }
}
