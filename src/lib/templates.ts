export interface ModuleFlags {
  enablePhysical?: boolean;
  enableDigital?: boolean;
  enableAppointments?: boolean;
}

/**
 * Generates tailored default WhatsApp welcome and FAQ messages
 * matching the business modules enabled by Super-Admin.
 */
export function buildModuleDefaults(
  businessName: string,
  modules: ModuleFlags
): { welcomeMessage: string; faqText: string } {
  const name = businessName.trim() || "nuestro negocio";
  const phys = Boolean(modules.enablePhysical);
  const dig = Boolean(modules.enableDigital);
  const appt = Boolean(modules.enableAppointments);

  // 1. Solo Turnos (Barbería / Peluquería / Consultorio)
  if (appt && !phys && !dig) {
    return {
      welcomeMessage:
        `👋 ¡Hola! Gracias por comunicarte con *${name}*\n` +
        `Somos especialistas en atención ágil y profesional:\n\n` +
        `✅ Cortes y estilos a tu medida\n` +
        `✅ Turnos por WhatsApp sin hacer fila\n` +
        `✅ Atención puntual y confiable\n\n` +
        `📩 Elige una opción abajo para continuar:`,
      faqText:
        `✅ Agenda tu turno fácil sin hacer fila presencial.\n` +
        `⏰ Recibirás aviso por WhatsApp cuando sea tu turno.\n` +
        `📊 Puedes consultar la fila en vivo o cancelar desde este chat.`,
    };
  }

  // 2. Solo Productos Digitales
  if (dig && !phys && !appt) {
    return {
      welcomeMessage:
        `👋 ¡Hola! Gracias por comunicarte con *${name}*\n` +
        `Te ofrecemos productos y recursos digitales de entrega inmediata:\n\n` +
        `✅ Acceso o descarga al instante al confirmar tu pago\n` +
        `✅ Soporte directo por este WhatsApp\n` +
        `✅ Compra rápida y 100% segura\n\n` +
        `📩 Elige una opción abajo para continuar:`,
      faqText:
        `✅ Pago 100% seguro.\n` +
        `⚡ Productos digitales se entregan al instante por este WhatsApp al confirmar tu pago.\n` +
        `💬 Si necesitas ayuda personalizada, solicita un asesor desde el menú.`,
    };
  }

  // 3. Solo Productos Físicos / Domicilios
  if (phys && !dig && !appt) {
    return {
      welcomeMessage:
        `👋 ¡Hola! Gracias por comunicarte con *${name}*\n` +
        `Contamos con atención rápida y pedidos en línea:\n\n` +
        `✅ Productos frescos y garantizados\n` +
        `✅ Envío a domicilio / cálculo exacto en mapa\n` +
        `✅ Seguimiento de tu pedido en tiempo real\n\n` +
        `📩 Elige una opción abajo para empezar:`,
      faqText:
        `✅ Pago seguro por transferencia o link en línea.\n` +
        `🛵 Envíos a domicilio con seguimiento en tiempo real.\n` +
        `📍 Comparte tu ubicación de WhatsApp para calcular el costo exacto.`,
    };
  }

  // 4. Físicos + Digitales (sin turnos)
  if (phys && dig && !appt) {
    return {
      welcomeMessage:
        `👋 ¡Hola! Gracias por comunicarte con *${name}*\n` +
        `Encuentra productos físicos y digitales en un solo lugar:\n\n` +
        `✅ Productos digitales con entrega inmediata\n` +
        `✅ Productos físicos con envío a domicilio\n` +
        `✅ Atención rápida y compra segura\n\n` +
        `📩 Elige una opción abajo para continuar:`,
      faqText:
        `✅ Pago seguro por transferencia o link de pago.\n` +
        `⚡ Productos digitales se entregan al instante por este WhatsApp.\n` +
        `📦 Productos físicos se despachan a domicilio con seguimiento en vivo.`,
    };
  }

  // 5. Combinado (Turnos + Físicos y/o Digitales)
  const bullets: string[] = [];
  const faqs: string[] = ["✅ Pago seguro y confirmación inmediata."];
  if (appt) {
    bullets.push("✅ Agenda de turnos y citas por WhatsApp sin hacer fila");
    faqs.push("📅 Recibes aviso por WhatsApp cuando sea tu turno.");
  }
  if (dig) {
    bullets.push("✅ Productos digitales con entrega al instante");
    faqs.push("⚡ Productos digitales se entregan inmediatamente tras confirmar el pago.");
  }
  if (phys) {
    bullets.push("✅ Productos físicos con envío a domicilio y seguimiento");
    faqs.push("🛵 Productos físicos se despachan a domicilio con seguimiento en vivo.");
  }

  return {
    welcomeMessage:
      `👋 ¡Hola! Gracias por comunicarte con *${name}*\n` +
      `¿Cómo te podemos ayudar hoy?\n\n` +
      `${bullets.join("\n")}\n\n` +
      `📩 Elige una opción abajo para continuar:`,
    faqText: faqs.join("\n"),
  };
}
