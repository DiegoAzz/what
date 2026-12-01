import { query } from "./db";
import { formatMoney } from "./currency";
import {
  OutboundUiMessage,
  WhatsAppSendConfig,
  sendWhatsAppButtons,
  sendWhatsAppDocument,
  sendWhatsAppList,
  sendWhatsAppText,
} from "./whatsapp";

export interface BusinessRow {
  id: string;
  name: string;
  phone_number_id: string | null;
  access_token: string | null;
  alert_phone: string | null;
  subscription_status: "active" | "trial" | "suspended";
  expires_at: string | null;
  welcome_message: string;
  faq_text: string;
  human_handoff_text: string;
  currency?: string;
  shipping_cost: string;
  payment_instructions: string;
}

interface SessionRow {
  id: string;
  business_id: string;
  phone: string;
  contact_name: string | null;
  step: string;
  selected_product_id: string | null;
  captured_data: Record<string, string>;
  bot_paused: boolean;
}

interface ProductRow {
  id: string;
  name: string;
  type: "digital" | "fisico";
  price: string;
  stock: number;
  short_desc: string;
  long_desc: string;
  image_url: string | null;
  delivery_url: string | null;
  active: boolean;
}

export interface InboundInput {
  fromPhone: string;
  contactName?: string;
  textBody?: string;
  interactiveId?: string;
  waMessageId?: string;
  dryRun?: boolean;
}

async function saveMessage(params: {
  businessId: string;
  sessionId: string;
  direction: "inbound" | "outbound";
  sender: "customer" | "bot" | "human";
  msgType: string;
  content: string;
  waMessageId?: string;
}) {
  await query(
    `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content, wa_message_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      params.businessId,
      params.sessionId,
      params.direction,
      params.sender,
      params.msgType,
      params.content,
      params.waMessageId || null,
    ]
  );
}

async function updateSession(
  sessionId: string,
  fields: Partial<{
    step: string;
    selectedProductId: string | null;
    capturedData: Record<string, string>;
    botPaused: boolean;
  }>
) {
  const currentRes = await query<SessionRow>("SELECT * FROM sessions WHERE id = $1", [sessionId]);
  if (currentRes.rowCount === 0) return;
  const current = currentRes.rows[0];

  await query(
    `UPDATE sessions
     SET step = $2,
         selected_product_id = $3,
         captured_data = $4,
         bot_paused = $5,
         last_interaction = NOW()
     WHERE id = $1`,
    [
      sessionId,
      fields.step ?? current.step,
      fields.selectedProductId !== undefined ? fields.selectedProductId : current.selected_product_id,
      JSON.stringify(fields.capturedData ?? current.captured_data ?? {}),
      fields.botPaused !== undefined ? fields.botPaused : current.bot_paused,
    ]
  );
}

export async function processInboundMessage(
  business: BusinessRow,
  input: InboundInput
): Promise<{
  session: SessionRow;
  replies: OutboundUiMessage[];
  ignoredReason?: string;
}> {
  // Verificar suscripción del cliente SaaS
  if (business.subscription_status === "suspended") {
    return {
      session: {} as SessionRow,
      replies: [],
      ignoredReason: "Suscripción suspendida",
    };
  }
  if (business.expires_at && new Date(business.expires_at).getTime() < Date.now()) {
    return {
      session: {} as SessionRow,
      replies: [],
      ignoredReason: "Suscripción vencida",
    };
  }

  // Upsert sesión del cliente final
  const upsertRes = await query<SessionRow>(
    `INSERT INTO sessions (business_id, phone, contact_name)
     VALUES ($1, $2, $3)
     ON CONFLICT (business_id, phone)
     DO UPDATE SET
       contact_name = COALESCE(EXCLUDED.contact_name, sessions.contact_name),
       last_interaction = NOW()
     RETURNING *`,
    [business.id, input.fromPhone, input.contactName || null]
  );
  const session = upsertRes.rows[0];

  const prevCountRes = await query<{ cnt: number }>(
    "SELECT COUNT(*)::int AS cnt FROM messages WHERE session_id = $1",
    [session.id]
  );
  const isFirstMessage = (prevCountRes.rows[0]?.cnt || 0) === 0;

  const userDisplayText = input.interactiveId
    ? `[Opción] ${input.textBody || input.interactiveId}`
    : (input.textBody || "").trim();

  await saveMessage({
    businessId: business.id,
    sessionId: session.id,
    direction: "inbound",
    sender: "customer",
    msgType: input.interactiveId ? "interactive" : "text",
    content: userDisplayText || "(mensaje)",
    waMessageId: input.waMessageId,
  });

  const waConfig: WhatsAppSendConfig = {
    phoneNumberId: business.phone_number_id || "",
    accessToken: business.access_token || "",
    dryRun: input.dryRun,
  };

  const lower = (input.textBody || "").trim().toLowerCase();
  const isResetKeyword = [
    "hola",
    "ola",
    "buenas",
    "buenos dias",
    "buenos días",
    "buenas tardes",
    "buenas noches",
    "menu",
    "menú",
    "inicio",
    "reiniciar",
    "start",
    "info",
    "carta",
    "catalogo",
    "catálogo",
    "precios",
  ].includes(lower);

  // Si está en modo humano y no pidió menú/reinicio, no responde el bot
  if (session.bot_paused && !isResetKeyword) {
    return { session, replies: [], ignoredReason: "Bot pausado (atención humana)" };
  }

  const replies: OutboundUiMessage[] = [];
  const emit = async (promise: Promise<OutboundUiMessage & { waMessageId?: string }>) => {
    const out = await promise;
    await saveMessage({
      businessId: business.id,
      sessionId: session.id,
      direction: "outbound",
      sender: "bot",
      msgType: out.msgType,
      content: out.text,
      waMessageId: out.waMessageId,
    });
    replies.push(out);
  };

  const sendWelcome = async () => {
    await updateSession(session.id, {
      step: "INICIO",
      selectedProductId: null,
      capturedData: {},
      botPaused: false,
    });

    const typeCounts = await query<{ type: "digital" | "fisico" }>(
      `SELECT DISTINCT type FROM products
       WHERE business_id = $1 AND active = TRUE AND (type = 'digital' OR stock > 0)`,
      [business.id]
    );
    const hasDigital = typeCounts.rows.some((r) => r.type === "digital");
    const hasFisico = typeCounts.rows.some((r) => r.type === "fisico");

    let initialButtons: Array<{ id: string; title: string }>;
    if (hasFisico && !hasDigital) {
      initialButtons = [
        { id: "CAT_FISICO", title: "🍔 Ver Menú" },
        { id: "VER_FAQ_INICIO", title: "❓ Dudas y envíos" },
        { id: "MODO_ASESOR", title: "💬 Hablar con asesor" },
      ];
    } else if (hasDigital && !hasFisico) {
      initialButtons = [
        { id: "CAT_DIGITAL", title: "💻 Ver Catálogo" },
        { id: "VER_FAQ_INICIO", title: "❓ Dudas frecuentes" },
        { id: "MODO_ASESOR", title: "💬 Hablar con asesor" },
      ];
    } else {
      initialButtons = [
        { id: "CAT_DIGITAL", title: "Digitales" },
        { id: "CAT_FISICO", title: "Físicos" },
        { id: "MODO_ASESOR", title: "Hablar con asesor" },
      ];
    }

    await emit(sendWhatsAppButtons(waConfig, input.fromPhone, business.welcome_message, initialButtons));
  };

  // 1. Primer mensaje de un cliente nuevo, saludo natural, o botón de volver al inicio
  if (isFirstMessage || isResetKeyword || input.interactiveId === "VOLVER_INICIO" || (session.step === "INICIO" && !input.interactiveId)) {
    await sendWelcome();
    return { session, replies };
  }

  if (input.interactiveId === "MODO_ASESOR") {
    await updateSession(session.id, { step: "MODO_HUMANO", botPaused: true });
    await emit(sendWhatsAppText(waConfig, input.fromPhone, business.human_handoff_text));
    return { session, replies };
  }

  // 2. Categoría elegida -> Lista de productos desde PostgreSQL
  if (input.interactiveId === "CAT_DIGITAL" || input.interactiveId === "CAT_FISICO") {
    const typeFilter = input.interactiveId === "CAT_DIGITAL" ? "digital" : "fisico";
    const prodRes = await query<ProductRow>(
      `SELECT * FROM products
       WHERE business_id = $1 AND active = TRUE AND type = $2
         AND (type = 'digital' OR stock > 0)
       ORDER BY created_at ASC
       LIMIT 10`,
      [business.id, typeFilter]
    );

    if (prodRes.rowCount === 0) {
      await emit(
        sendWhatsAppButtons(
          waConfig,
          input.fromPhone,
          `Por ahora no hay productos ${typeFilter === "digital" ? "digitales" : "físicos"} disponibles.`,
          [{ id: "VOLVER_INICIO", title: "Volver al menú" }]
        )
      );
      return { session, replies };
    }

    await updateSession(session.id, { step: "CATALOGO" });
    const label = typeFilter === "digital" ? "Digitales" : "Físicos";
    await emit(
      sendWhatsAppList(
        waConfig,
        input.fromPhone,
        `Estos son nuestros productos *${label}* disponibles. Selecciona uno para ver detalles y comprar:`,
        `Ver ${label}`,
        label,
        prodRes.rows.map((p) => ({
          id: `PROD_${p.id}`,
          title: p.name,
          description: `${formatMoney(p.price, business.currency)} · ${p.short_desc}`,
        }))
      )
    );
    return { session, replies };
  }

  // 3. Producto seleccionado desde Lista
  if (input.interactiveId?.startsWith("PROD_")) {
    const productId = input.interactiveId.replace("PROD_", "");
    const prodRes = await query<ProductRow>(
      "SELECT * FROM products WHERE id = $1 AND business_id = $2 AND active = TRUE",
      [productId, business.id]
    );
    if (prodRes.rowCount === 0) {
      await sendWelcome();
      return { session, replies };
    }

    const p = prodRes.rows[0];
    await updateSession(session.id, { step: "DETALLE", selectedProductId: p.id });

    const extra =
      p.type === "digital"
        ? "⚡ Entrega digital automática tras confirmar pago"
        : `📦 En stock: ${p.stock} | Envío: ${formatMoney(business.shipping_cost, business.currency)}`;

    const pitch = `*${p.name}*\n💰 Precio: ${formatMoney(p.price, business.currency)}\n${extra}\n\n${p.long_desc}`;
    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        pitch,
        [
          { id: "COMPRAR_AHORA", title: "Comprar ahora" },
          { id: "VER_FAQ", title: "Dudas frecuentes" },
          { id: "VOLVER_INICIO", title: "Menú principal" },
        ],
        p.image_url || undefined
      )
    );
    return { session, replies };
  }

  // 4. Preguntas frecuentes
  if (input.interactiveId === "VER_FAQ_INICIO") {
    await emit(
      sendWhatsAppButtons(waConfig, input.fromPhone, business.faq_text, [
        { id: "VOLVER_INICIO", title: "Menú principal" },
        { id: "MODO_ASESOR", title: "Hablar con asesor" },
      ])
    );
    return { session, replies };
  }

  if (input.interactiveId === "VER_FAQ") {
    await emit(
      sendWhatsAppButtons(waConfig, input.fromPhone, business.faq_text, [
        { id: "COMPRAR_AHORA", title: "Comprar ahora" },
        { id: "VOLVER_INICIO", title: "Menú principal" },
      ])
    );
    return { session, replies };
  }

  // 5. Iniciar Checkout
  if (input.interactiveId === "COMPRAR_AHORA") {
    if (!session.selected_product_id) {
      await sendWelcome();
      return { session, replies };
    }
    await updateSession(session.id, { step: "CHECKOUT_NOMBRE", capturedData: {} });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        "¡Perfecto! 🙌 Para registrar tu pedido, escribe tu *nombre completo*:"
      )
    );
    return { session, replies };
  }

  // 6. Captura de datos según paso del embudo
  const textValue = (input.textBody || "").trim();
  const prodRes = session.selected_product_id
    ? await query<ProductRow>("SELECT * FROM products WHERE id = $1 AND business_id = $2", [
        session.selected_product_id,
        business.id,
      ])
    : null;
  const selectedProduct = prodRes?.rows[0];

  if (session.step === "CHECKOUT_NOMBRE" && textValue) {
    const captured = { ...(session.captured_data || {}), nombre: textValue };
    if (selectedProduct?.type === "digital") {
      await updateSession(session.id, { step: "CHECKOUT_CORREO", capturedData: captured });
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          `Gracias, ${textValue}. Escribe tu *correo electrónico* para enviarte respaldo:`
        )
      );
    } else {
      await updateSession(session.id, { step: "CHECKOUT_CIUDAD", capturedData: captured });
      await emit(
        sendWhatsAppText(waConfig, input.fromPhone, `Gracias, ${textValue}. ¿En qué *ciudad* recibes el envío?`)
      );
    }
    return { session, replies };
  }

  if (session.step === "CHECKOUT_CORREO" && textValue && selectedProduct) {
    const captured = { ...(session.captured_data || {}), correo: textValue };
    await createOrderAndSendPayment(business, session, selectedProduct, captured, waConfig, emit);
    return { session, replies };
  }

  if (session.step === "CHECKOUT_CIUDAD" && textValue) {
    const captured = { ...(session.captured_data || {}), ciudad: textValue };
    await updateSession(session.id, { step: "CHECKOUT_DIRECCION", capturedData: captured });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        `Perfecto (${textValue}). Ahora escribe tu *dirección exacta y barrio*:`
      )
    );
    return { session, replies };
  }

  if (session.step === "CHECKOUT_DIRECCION" && textValue && selectedProduct) {
    const captured = { ...(session.captured_data || {}), direccion: textValue };
    await createOrderAndSendPayment(business, session, selectedProduct, captured, waConfig, emit);
    return { session, replies };
  }

  // Fallback determinístico sin IA
  await emit(
    sendWhatsAppButtons(
      waConfig,
      input.fromPhone,
      "Usa los botones para avanzar en el catálogo o escribe *menu* para empezar de nuevo 👇",
      [
        { id: "VOLVER_INICIO", title: "Ver menú" },
        { id: "MODO_ASESOR", title: "Hablar con asesor" },
      ]
    )
  );
  return { session, replies };
}

async function createOrderAndSendPayment(
  business: BusinessRow,
  session: SessionRow,
  product: ProductRow,
  captured: Record<string, string>,
  waConfig: WhatsAppSendConfig,
  emit: (p: Promise<OutboundUiMessage & { waMessageId?: string }>) => Promise<void>
) {
  const subtotal = Number(product.price);
  const shipping = product.type === "fisico" ? Number(business.shipping_cost || 0) : 0;
  const total = subtotal + shipping;

  const orderRes = await query<{ id: string }>(
    `INSERT INTO orders (business_id, session_id, product_id, customer_phone, type, subtotal, shipping, total, status, customer_data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9)
     RETURNING id`,
    [
      business.id,
      session.id,
      product.id,
      session.phone,
      product.type,
      subtotal,
      shipping,
      total,
      JSON.stringify(captured),
    ]
  );
  const orderId = orderRes.rows[0].id.slice(0, 8).toUpperCase();

  await updateSession(session.id, { step: "ESPERANDO_PAGO", capturedData: captured });

  const summary =
    product.type === "digital"
      ? `🧾 *Pedido #${orderId}*\nProducto: ${product.name}\nTotal a pagar: *${formatMoney(total, business.currency)}*\n\n${business.payment_instructions}`
      : `🧾 *Pedido #${orderId}*\nProducto: ${product.name}\nEnvío (${captured.ciudad}): ${formatMoney(shipping, business.currency)}\nTotal a pagar: *${formatMoney(total, business.currency)}*\n\n${business.payment_instructions}`;

  await emit(
    sendWhatsAppButtons(waConfig, session.phone, summary, [
      { id: "MODO_ASESOR", title: "Enviar comprobante" },
      { id: "VOLVER_INICIO", title: "Menú principal" },
    ])
  );

  // Notificar al dueño si tiene alert_phone configurado
  if (business.alert_phone && !waConfig.dryRun) {
    await sendWhatsAppText(
      waConfig,
      business.alert_phone,
      `🔔 Nuevo pedido #${orderId} en *${business.name}*\nCliente: ${captured.nombre || session.phone}\nProducto: ${product.name}\nTotal: ${formatMoney(total, business.currency)}`
    );
  }
}

export async function fulfillOrderPaid(orderId: string, dryRun = false) {
  const orderRes = await query<{
    id: string;
    business_id: string;
    session_id: string;
    product_id: string;
    customer_phone: string;
    type: "digital" | "fisico";
    status: string;
    customer_data: Record<string, string>;
  }>("SELECT * FROM orders WHERE id = $1", [orderId]);

  if (orderRes.rowCount === 0) throw new Error("Pedido no encontrado");
  const order = orderRes.rows[0];
  if (order.status === "paid" || order.status === "delivered") {
    return { alreadyPaid: true };
  }

  const [bizRes, prodRes] = await Promise.all([
    query<BusinessRow>("SELECT * FROM businesses WHERE id = $1", [order.business_id]),
    query<ProductRow>("SELECT * FROM products WHERE id = $1", [order.product_id]),
  ]);

  const business = bizRes.rows[0];
  const product = prodRes.rows[0];
  if (!business || !product) throw new Error("Negocio o producto no encontrado");

  await query("UPDATE orders SET status = 'paid' WHERE id = $1", [order.id]);

  if (product.type === "fisico") {
    await query("UPDATE products SET stock = GREATEST(stock - 1, 0) WHERE id = $1", [product.id]);
  }

  const waConfig: WhatsAppSendConfig = {
    phoneNumberId: business.phone_number_id || "",
    accessToken: business.access_token || "",
    dryRun,
  };

  const shortId = order.id.slice(0, 8).toUpperCase();
  let deliveredMessage: OutboundUiMessage;
  if (product.type === "digital") {
    const link = product.delivery_url || "https://what.appzplay.online";
    const msg = `✅ *¡Pago confirmado (#${shortId})!*\nGracias por comprar *${product.name}*.\nAquí tienes tu acceso/archivo digital:\n${link}`;
    const sent = link.toLowerCase().includes(".pdf")
      ? await sendWhatsAppDocument(waConfig, order.customer_phone, msg, link, `${product.name}.pdf`)
      : await sendWhatsAppText(waConfig, order.customer_phone, msg);

    await saveMessage({
      businessId: business.id,
      sessionId: order.session_id,
      direction: "outbound",
      sender: "bot",
      msgType: sent.msgType,
      content: sent.text,
      waMessageId: sent.waMessageId,
    });
    await query("UPDATE orders SET status = 'delivered' WHERE id = $1", [order.id]);
    deliveredMessage = sent;
  } else {
    const msg = `✅ *¡Pago confirmado (#${shortId})!*\nTu pedido de *${product.name}* pasó a despacho hacia *${order.customer_data?.direccion || ""}, ${order.customer_data?.ciudad || ""}*. Te avisaremos por aquí cuando salga.`;
    const sent = await sendWhatsAppText(waConfig, order.customer_phone, msg);
    await saveMessage({
      businessId: business.id,
      sessionId: order.session_id,
      direction: "outbound",
      sender: "bot",
      msgType: sent.msgType,
      content: sent.text,
      waMessageId: sent.waMessageId,
    });
    deliveredMessage = sent;
  }

  await updateSession(order.session_id, { step: "ENTREGADO", botPaused: false });
  return { ok: true, deliveredMessage };
}
