# Zafiro POS

[English](README.md) · **Español**

**Punto de venta móvil y offline-first para bodegas y comercios venezolanos.**

La caja funciona sin internet: vende, cobra, fía y emite ticket aunque no haya señal.
Vuelve a la vida cuando la hay, para actualizar la tasa de cambio.

Android · React Native + Expo SDK 58 · TypeScript · SQLite cifrado (SQLCipher)

![Venta](docs/screenshots/04-venta.png)

---

## 🧭 Qué resuelve

Un POS pensado para cómo se vende de verdad en un comercio pequeño:

| Problema real | Cómo lo resuelve |
|---|---|
| "Se fue el internet y no puedo cobrar" | Todo corre en el teléfono; la venta no depende de la red |
| "Los precios están en dólares pero cobro en bolívares" | Doble moneda con tasa BCV editable y conversión por venta |
| "El cliente se llevó la mercancía fiada" | Cuenta por cobrar por cliente, con abonos y saldo |
| "No sé cuánto vendí hoy" | Reportes por día, semana, mes o período, exportables a CSV y PDF |
| "Cualquiera abre la caja" | PIN con Argon2id, biometría y bloqueo de capturas de pantalla |
| "Se me dañó el teléfono y perdí todo" | Copias de seguridad manuales y automáticas |

---

## ✨ Funcionalidad

- **Venta**: grilla de productos con búsqueda por nombre o SKU, carrito, cantidades y venta por peso (kilo/litro).
- **Cobro**: efectivo, tarjeta, transferencia, pago móvil, **pago dividido** y **fiado** con cliente.
- **Vuelto**: campo de efectivo recibido con cálculo automático del cambio.
- **Ticket**: numerado, con IVA, guardado como PDF, impresión y devolución o anulación de la venta.
- **Catálogo**: alta y edición de productos con SKU, precio, costo, stock, stock mínimo, categoría y estado.
- **Inventario**: entradas de stock, alertas de bajo stock y ajustes.
- **Clientes**: cuenta corriente, abonos y estado de cuenta.
- **Gastos**: registro de proveedores y servicios, restados del neto del período.
- **Devoluciones**: devolución parcial o total con reposición de stock.
- **Reportes**: total vendido, ventas, efectivo, devoluciones, gastos y neto; exportación a CSV y PDF.
- **Multi-moneda**: precios en USD, cobro en USD o Bs, tasa BCV y conversión de todo el historial.
- **Seguridad**: PIN de 6 dígitos con Argon2id, bloqueo por intentos, biometría opcional y capturas de pantalla bloqueadas.
- **Ajustes**: negocio, apariencia (claro/oscuro), moneda y tasa, IVA, seguridad, copias de seguridad, impresora y registro de actividad.

---

## 🖼️ Capturas

| Activación | Productos | Venta |
|---|---|---|
| ![Activación](docs/screenshots/01-activacion.png) | ![Productos](docs/screenshots/03-productos.png) | ![Venta](docs/screenshots/04-venta.png) |

| Cobro | Pago completo | Ticket |
|---|---|---|
| ![Cobro](docs/screenshots/05-cobro.png) | ![Pago confirmado](docs/screenshots/06-pago-confirmado.png) | ![Ticket](docs/screenshots/07-ticket.png) |

| Reportes | Ajustes | Catálogo vacío |
|---|---|---|
| ![Reportes](docs/screenshots/08-reportes.png) | ![Ajustes](docs/screenshots/09-ajustes.png) | ![Vacío](docs/screenshots/02-productos-vacio.png) |

---

## 🛠️ Stack

| Parte | Tecnología |
|---|---|
| App | React Native 0.88 + Expo SDK 58 + TypeScript |
| Rutas | Expo Router (file-based) |
| Estado y datos | SQLite en el teléfono con **SQLCipher** (`expo-sqlite` + `useSQLCipher`) |
| Clave de la base | `expo-secure-store` |
| PIN | Argon2id (`@noble/hashes`) con comparación en tiempo constante |
| UI | Sistema propio de tokens y componentes (Material 3), Reanimated |
| Archivos | `expo-print`, `expo-sharing`, `expo-file-system` |
| Seguridad de pantalla | `expo-screen-capture` + `expo-local-authentication` |
| Pruebas | `node:sqlite` en memoria, sin teléfono ni red |

**Sin backend.** No hay servidor, no hay cuenta, no hay nube: el comercio es dueño de sus datos.

---

## 🏗️ Arquitectura

```
src/
├── app/            Rutas (Expo Router): tabs + pantallas de flujo
├── domain/         Reglas puras: dinero, tasas, totales, stock, fiado
├── application/    Casos de uso: vender, devolver, ajustar stock, gastos
├── data/           Esquema, migraciones y repositorios sobre SQLite
├── features/       UI por dominio: venta, catálogo, clientes, reportes, auth
├── components/     Sistema visual reutilizable
├── theme/          Tokens: color, tipografía, espaciado, radios
└── lib/            Utilidades: formato, PDF, CSV, impresión
```

La separación es deliberada:

- **`domain`** no sabe que existe React Native. Se puede probar con Node puro.
- **`application`** orquesta casos de uso y transacciones.
- **`data`** es el único lugar que habla SQL.
- **`features`** contiene la UI y consume casos de uso.

Las migraciones son versionadas y se aplican al abrir la base. Una base existente se
actualiza sin perder datos (hay pruebas que migran una base v3 real).

---

## 🚀 Desarrollo

Requisitos: **Node 24+** (usa `node:sqlite` en las pruebas) y Android 8+ para el teléfono.

```bash
npm install
npm run typecheck     # TypeScript estricto
npm run lint          # ESLint
npm run test:local    # 45 pruebas, sin red y sin teléfono
npx expo start        # Expo Go o emulador
```

### Vista previa en el navegador

```bash
npx expo start --web
```

La app usa SQLite con SQLCipher y módulos nativos; en web sirve para revisar la UI,
no para validar el comportamiento de la base.

### APK

El APK **no se versiona** (`builds/` está ignorado). Se compila localmente:

```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
```

El artefacto queda en `android/app/build/outputs/apk/release/`. En Windows conviene
compilar en una ruta corta para no chocar con el límite de 260 caracteres.

---

## 🧪 Pruebas

```bash
npm run test:local
```

**45 pruebas** que corren en Node contra una base SQLite en memoria:

| Área | Qué verifica |
|---|---|
| Ventas | totales, IVA, vuelto y venta por peso |
| Devoluciones | devolución parcial, reposición de stock |
| Fiado | saldo en dólares, abonos a la tasa del día |
| Gastos | registro, suma y efecto en el neto |
| Moneda | conversión de catálogo e historial, tasa por venta |
| Seguridad | PIN con Argon2id y comparación segura |
| Migraciones | una base v3 existente migra sin perder datos |
| BCV | lectura de la tasa desde el HTML del Banco Central |

```bash
npm run typecheck   # debe pasar antes de cada entrega
```

---

## 🔐 Seguridad y datos

| Medida | Implementación |
|---|---|
| Base de datos | SQLite cifrado con SQLCipher |
| Clave de cifrado | Generada en el dispositivo y guardada en `expo-secure-store` |
| PIN | Hash Argon2id, nunca se guarda el PIN |
| Intentos fallidos | Bloqueo temporal tras varios intentos |
| Biometría | Opcional, vía `expo-local-authentication` |
| Capturas | Bloqueadas con `expo-screen-capture` |
| Datos | Solo en el teléfono; no hay servidor ni telemetría |
| Secretos | Sin `.env` ni claves en el repositorio |

---

## 📈 Roadmap

- [x] Venta, cobro y ticket con IVA
- [x] Fiado, abonos y estado de cuenta
- [x] Devoluciones y gastos
- [x] Reportes con exportación CSV y PDF
- [x] Multi-moneda con tasa BCV
- [x] PIN, biometría y SQLCipher
- [ ] Impresión térmica por Bluetooth
- [ ] Sincronización opcional entre cajas
- [ ] Catálogo con imágenes

---


## Licencia

Propietaria. Copyright © 2026 Segar Devs. Todos los derechos reservados.
Se permite leer y evaluar el código; no se autoriza su uso, copia, modificación ni distribución sin permiso escrito.
Ver [LICENSE](LICENSE).
