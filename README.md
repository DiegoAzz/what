# WhatSaaS — Plataforma Multi-Negocio de Chatbots WhatsApp (API Oficial)

Sistema SaaS listo para desplegar en **Coolify** (`what.appzplay.online`) que permite vender suscripciones de chatbots de WhatsApp (sin IA, basados en embudos interactivos con botones y listas oficiales de Meta) para productos digitales y físicos.

## Módulos incluidos
1. **Panel Super-Admin (`/admin`):** crear clientes/negocios, asignar planes y vencimientos, activar/suspender suscripciones y cargar credenciales de Meta Cloud API (`phone_number_id`, `waba_id`, `access_token`).
2. **Panel del Cliente (`/dashboard`):**
   - Catálogo de productos digitales (entrega automática) y físicos (control de stock y envío).
   - Editor de embudo (bienvenida, FAQ, costo de envío, instrucciones de pago, alertas al dueño).
   - Inbox en vivo con botón **Pausar Bot / Responder manualmente**.
   - Gestión de pedidos (`Confirmar Pago / Entregar` y `Marcar Enviado`).
   - Simulador conectado directo a PostgreSQL para probar el embudo antes de conectar Meta.
3. **Webhooks oficiales:**
   - `GET/POST /api/webhook/whatsapp` (WhatsApp Business Cloud API).
   - `POST /api/webhook/pagos` (confirmación automática de pagos).
   - `GET /api/health` (healthcheck para Coolify/Traefik).

---

## Despliegue en Coolify (`what.appzplay.online`)

1. **Crear Base de Datos en Coolify:**
   - Agrega un recurso **PostgreSQL** en tu proyecto de Coolify y copia su URL interna (`DATABASE_URL`).
   - Al arrancar la app, `src/lib/db.ts` crea automáticamente todas las tablas y el usuario Super-Admin inicial.

2. **Crear Aplicación en Coolify:**
   - Repositorio Git: `https://github.com/DiegoAzz/what.git`
   - Build Pack: **Dockerfile**
   - Dominio: `https://what.appzplay.online`
   - Puerto expuesto: `3000`
   - Healthcheck path: `/api/health`

3. **Variables de entorno en Coolify:**
   Usa `.env.example` como guía:
   - `DATABASE_URL`
   - `JWT_SECRET` (cadena aleatoria larga)
   - `ADMIN_EMAIL` (tu correo Super-Admin)
   - `ADMIN_PASSWORD` (tu contraseña Super-Admin)
   - `META_VERIFY_TOKEN` (ej. `what_appzplay_verify_2026`)
   - `NEXT_PUBLIC_APP_URL=https://what.appzplay.online`

4. **Configurar Meta for Developers:**
   - Callback URL del Webhook: `https://what.appzplay.online/api/webhook/whatsapp`
   - Verify Token: el mismo valor de `META_VERIFY_TOKEN`
   - Suscribir el campo `messages`.

<!-- Prueba de despliegue automático de Coolify con la URL corregida del webhook. -->
