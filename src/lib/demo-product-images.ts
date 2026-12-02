import { fastFoodMainItems } from "./fast-food-demo";

export const demoProductImages = new Map([
  ...fastFoodMainItems.map(({ name, imagePath }): [string, string] => [name, imagePath]),
  ["Guía Digital de Bienvenida", "/demo/guia-digital.jpg"],
  ["Producto Físico Demo", "/demo/combo-perro.jpg"],
]);
