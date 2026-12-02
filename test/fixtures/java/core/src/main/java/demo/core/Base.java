package demo.core;

/** Common code of the shapes. */
public abstract class Base implements Shape {
  private final String label;

  protected Base(String label) {
    this.label = label;
  }

  @Override
  public String name() {
    return label;
  }
}
