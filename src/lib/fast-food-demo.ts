interface FastFoodDemoItem {
  name: string;
  copPrice: number;
  otherPrice: number;
  stock: number;
  shortDescription: string;
  description: string;
  imagePath: string;
}

export const fastFoodMainItems: FastFoodDemoItem[] = [
  {
    name: "Perro Especial Julio",
    copPrice: 18000,
    otherPrice: 16,
    stock: 50,
    shortDescription: "Salchicha americana, tocineta, queso fundido, ripio y salsas",
    description: "🌭 Nuestro perro caliente estrella.\nIncluye: salchicha americana a la plancha, doble queso mozzarella, tocineta crocante, cebolla caramelizada, papas ripio y salsas de la casa.",
    imagePath: "/demo/perro-especial.jpg",
  },
  {
    name: "Perro Sencillo Clásico",
    copPrice: 12000,
    otherPrice: 10,
    stock: 60,
    shortDescription: "Pan artesanal, salchicha, queso rallado, ripio y salsas",
    description: "🌭 El clásico de siempre para calmar el antojo.\nPan suave caliente, salchicha tradicional, queso costeño/mozzarella, papita ripio y salsas al gusto.",
    imagePath: "/demo/perro-sencillo.jpg",
  },
  {
    name: "Hamburguesa Doble Carne",
    copPrice: 26000,
    otherPrice: 22,
    stock: 35,
    shortDescription: "2 carnes 150g, doble cheddar, tocineta, vegetales y papas",
    description: "🍔 Doble carne artesanal a la parrilla con queso cheddar derretido, tocineta ahumada, lechuga, tomate, salsa especial y porción de papas francesas.",
    imagePath: "/demo/hamburguesa-doble.jpg",
  },
  {
    name: "Salchipapa Mixta Grande",
    copPrice: 28000,
    otherPrice: 24,
    stock: 40,
    shortDescription: "Papas crujientes, salchicha, pollo desmechado, carne y queso",
    description: "🍟 Para compartir o comer bien.\nBase grande de papas a la francesa, salchicha picada, pollo desmechado, trozos de carne, maíz tierno y gratinado de queso.",
    imagePath: "/demo/salchipapa-mixta.jpg",
  },
  {
    name: "Combo Perro + Papas + Gaseosa",
    copPrice: 23000,
    otherPrice: 19.5,
    stock: 45,
    shortDescription: "Perro Especial + porción de papas + bebida 400ml fría",
    description: "🥤 ¡El combo más pedido!\nLleva 1 Perro Especial Julio + papas a la francesa medianas + gaseosa 400ml bien fría.",
    imagePath: "/demo/combo-perro.jpg",
  },
];

export const fastFoodExtraItems: FastFoodDemoItem[] = [
  {
    name: "Gaseosa personal",
    copPrice: 4500,
    otherPrice: 2.5,
    stock: 48,
    shortDescription: "Bebida · Cola fría de 400 ml",
    description: "🥤 Gaseosa de cola de 400 ml, servida bien fría.",
    imagePath: "/demo/gaseosa-personal.jpg",
  },
  {
    name: "Limonada natural",
    copPrice: 6000,
    otherPrice: 3.5,
    stock: 30,
    shortDescription: "Bebida · Limón recién exprimido con hielo",
    description: "🍋 Limonada preparada al momento con limón fresco, agua y hielo. Vaso de 400 ml.",
    imagePath: "/demo/limonada-natural.jpg",
  },
  {
    name: "Jugo de maracuyá",
    copPrice: 7000,
    otherPrice: 4,
    stock: 25,
    shortDescription: "Bebida · Pulpa de maracuyá en agua, 400 ml",
    description: "🧃 Jugo frío preparado en agua con pulpa de maracuyá. Vaso de 400 ml.",
    imagePath: "/demo/jugo-maracuya.jpg",
  },
  {
    name: "Papas a la francesa",
    copPrice: 7500,
    otherPrice: 4.5,
    stock: 35,
    shortDescription: "Entrada · Porción de papas crujientes con salsa",
    description: "🍟 Porción de 180 g de papas a la francesa, doradas y con salsa de tomate.",
    imagePath: "/demo/papas-francesas.jpg",
  },
  {
    name: "Empanadas de carne x3",
    copPrice: 9000,
    otherPrice: 5,
    stock: 24,
    shortDescription: "Entrada · 3 empanadas de maíz con ají casero",
    description: "🥟 Tres empanadas colombianas de masa de maíz, rellenas de carne y papa. Incluyen ají casero al lado.",
    imagePath: "/demo/empanadas-carne.jpg",
  },
  {
    name: "Patacones con hogao",
    copPrice: 10000,
    otherPrice: 5.5,
    stock: 22,
    shortDescription: "Entrada · Patacones de plátano verde con hogao",
    description: "🍽️ Tres patacones crujientes de plátano verde con hogao de tomate y cebolla.",
    imagePath: "/demo/patacones-hogao.jpg",
  },
];

export const fastFoodDemoItems = [...fastFoodMainItems, ...fastFoodExtraItems];
