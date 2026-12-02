export type DeliveryDriver = {
  id: string;
  name: string;
  phone: string;
  active: boolean;
};

export function driverPhone(value: string) {
  const phone = value.trim().replace(/[\s().-]/g, "");
  return /^\+?\d{7,15}$/.test(phone) ? phone : null;
}
