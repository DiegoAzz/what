import { maxMenuCategoryLength, menuCategoryKey } from "./menu-categories";
import { maxOptionNameLength, maxOrderCents, maxProductOptions } from "./product-options";

export const maxProductImportRows = 500;
export const maxProductImportBytes = 1024 * 1024;

type Cell = string | number | boolean | null;
export type ImportProduct = {
  name: string;
  price: number;
  stock: number;
  trackStock: boolean | null;
  category: string | null;
  shortDescription: string;
  description: string;
  options: { name: string; extraCents: number }[];
};

export type ProductImportReport = {
  ready: number;
  added: number;
  updates: number;
  updated: number;
  duplicates: number;
  pending: number;
  errors: string[];
  examples: { name: string; price: number; stock: number; trackStock: boolean | null }[];
};

const supportedExtras = new Set([
  "borde de queso", "extra de queso", "vegetales", "carnes frias", "masa gruesa",
]);

function isCell(value: unknown): value is Cell {
  return value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

function cellText(value: Cell | undefined) {
  return String(value ?? "").trim();
}

function cellNumber(value: Cell | undefined) {
  if (typeof value === "number") return value;
  const text = typeof value === "string" ? value.trim() : "";
  return /^\d+(?:[.,]\d{1,2})?$/.test(text) ? Number(text.replace(",", ".")) : NaN;
}

function validPrice(amount: number) {
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= maxOrderCents && Math.abs(amount * 100 - cents) < 0.001;
}

export function parseProductImport(input: unknown, currency: string) {
  if (!Array.isArray(input) || input.length > maxProductImportRows + 10 ||
      !input.every((row): row is Cell[] => Array.isArray(row) && row.length <= 40 && row.every(isCell))) {
    throw new Error(`Usa un Excel de hasta ${maxProductImportRows} filas de productos y 40 columnas.`);
  }

  const nameHeaders = ["nombre", "nombre para catalogo", "producto"];
  const priceHeaders = ["precio", "precio cop"];
  const headerIndex = input.findIndex((row, index) => {
    if (index >= 10) return false;
    const headers = row.map(cell => menuCategoryKey(cellText(cell)));
    return headers.some(header => nameHeaders.includes(header)) && headers.some(header => priceHeaders.includes(header));
  });
  if (headerIndex === -1) throw new Error("Incluye las columnas Nombre y Precio en la hoja de carga.");

  const headerRow = input[headerIndex];
  const headers = headerRow.map(cell => menuCategoryKey(cellText(cell)));
  const column = (...names: string[]) => headers.findIndex(header => names.includes(header));
  const nameColumn = column(...nameHeaders);
  const priceColumn = column(...priceHeaders);
  const stockColumn = column("stock", "existencias");
  const modeColumn = column("disponibilidad");
  const categoryColumn = column("categoria", "categoria del menu qr");
  const shortColumn = column("descripcion corta");
  const descriptionColumn = column("descripcion", "descripcion completa");
  const pendingColumn = column("por confirmar");
  const extras = headers.flatMap((header, index) => {
    if (header.startsWith("adicional:")) return [{ index, name: cellText(headerRow[index]).split(":").slice(1).join(":").trim() }];
    if (supportedExtras.has(header)) return [{ index, name: cellText(headerRow[index]) }];
    return [];
  });

  if (headers[priceColumn] === "precio cop" && currency !== "COP") {
    throw new Error("El Excel tiene precios en COP y la moneda del negocio es distinta.");
  }

  const products: ImportProduct[] = [];
  const errors: string[] = [];
  const names = new Set<string>();
  let pending = 0;
  let duplicates = 0;
  const rows = input.slice(headerIndex + 1);
  if (rows.length > maxProductImportRows) throw new Error(`Usa hasta ${maxProductImportRows} filas por carga.`);

  rows.forEach((row, index) => {
    if (row.every(cell => !cellText(cell))) return;
    if (cellText(row[pendingColumn])) {
      pending++;
      return;
    }

    const name = cellText(row[nameColumn]).replace(/\s+/g, " ");
    const price = cellNumber(row[priceColumn]);
    const stock = cellText(row[stockColumn]) ? cellNumber(row[stockColumn]) : 0;
    const mode = menuCategoryKey(cellText(row[modeColumn]));
    const trackStock = mode === "con inventario" ? true : mode === "por preparacion" ? false : null;
    const category = cellText(row[categoryColumn]).replace(/\s+/g, " ");
    const description = cellText(row[descriptionColumn]) || cellText(row[shortColumn]) || name;
    const shortDescription = cellText(row[shortColumn]) || description.slice(0, 72).trim();
    const options = extras.filter(extra => cellText(row[extra.index])).map(extra => ({
      name: extra.name.replace(/\s+/g, " "), price: cellNumber(row[extra.index]),
    }));

    const line = headerIndex + index + 2;
    if (!name || name.length > 160 || typeof row[nameColumn] !== "string") {
      errors.push(`Fila ${line}: escribe un nombre de hasta 160 caracteres.`);
    } else if (mode && trackStock === null) {
      errors.push(`Fila ${line}: usa «Con inventario» o «Por preparación» en Disponibilidad.`);
    } else if (!validPrice(price) || !Number.isInteger(stock) || stock < 0 || stock > 2147483647) {
      errors.push(`Fila ${line}: revisa el precio y el stock.`);
    } else if (category.length > maxMenuCategoryLength || shortDescription.length > 72 || description.length > 4000 ||
      [name, category, shortDescription, description].some(text => text.includes("\0"))) {
      errors.push(`Fila ${line}: revisa la longitud de la categoría o de las descripciones.`);
    } else if (options.length > maxProductOptions || options.some(({ name, price }) =>
      !name || name.length > maxOptionNameLength || /[\p{Cc}]/u.test(name) || !validPrice(price)) ||
      new Set(options.map(option => option.name.toLowerCase())).size !== options.length) {
      errors.push(`Fila ${line}: revisa los nombres y precios de los adicionales.`);
    } else if (names.has(name.toLowerCase())) {
      duplicates++;
    } else {
      names.add(name.toLowerCase());
      products.push({ name, price, stock, trackStock, category: category || null, shortDescription, description,
        options: options.map(({ name, price }) => ({ name, extraCents: Math.round(price * 100) })) });
    }
  });

  return { products, errors, pending, duplicates };
}
