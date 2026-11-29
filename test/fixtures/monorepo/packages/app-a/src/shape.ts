import type { Shape } from "../../core/src/shape";

export class Square implements Shape {
  area(): number {
    return 4;
  }
}

export const unit: Shape = new Square();
