// src/calculos.ts
function diaNumero(f) {
  const [a, m, d] = f.split("-").map(Number);
  return Math.round(Date.UTC(a, m - 1, d) / 864e5);
}
function diasHastaLimite(hoy, fechaLimite) {
  const dif = diaNumero(fechaLimite) - diaNumero(hoy);
  if (dif < 0) return null;
  return Math.max(dif, 1);
}
function diaAFecha(n) {
  const r = new Date(n * 864e5);
  const dos2 = (x) => String(x).padStart(2, "0");
  return `${r.getUTCFullYear()}-${dos2(r.getUTCMonth() + 1)}-${dos2(r.getUTCDate())}`;
}
function siguienteVencimiento(f, r) {
  if (r === "semanal") return diaAFecha(diaNumero(f) + 7);
  if (r === "quincenal") return diaAFecha(diaNumero(f) + 15);
  const [a, m, d] = f.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  const dia = Math.min(d, ultimo);
  return diaAFecha(Math.round(Date.UTC(a, m, dia) / 864e5));
}
function etiquetaCuenta(c) {
  if (c.tipo === "efectivo") return "Efectivo";
  switch (c.subtipo) {
    case "ahorros":
      return "Cuenta de ahorros";
    case "inversiones":
      return "Inversiones";
    case "corriente":
      return "Cuenta corriente";
    case "transferencias":
      return "Para transferencias";
    case "otro":
      return "Otra forma de pago";
    default:
      return "Cuenta de banco";
  }
}
function cuentaPorDefecto(cuentas) {
  return cuentas.find((c) => c.tipo === "efectivo") ?? cuentas[0];
}
function efectos(m) {
  switch (m.tipo) {
    case "gasto":
      return m.medio === "tarjeta" || m.medio === "fiado" ? [] : [[m.cuentaId, -m.montoCentavos]];
    case "ingreso":
    case "reembolso":
    case "san":
    case "prestado":
    case "ajuste":
      return [[m.cuentaId, m.montoCentavos]];
    case "pagoCredito":
    case "sinClasificar":
      return [[m.cuentaId, -m.montoCentavos]];
    case "transferencia":
      return [
        [m.cuentaId, -m.montoCentavos],
        [m.cuentaDestinoId, m.montoCentavos]
      ];
  }
}
function todosLosEfectos(e) {
  const lista2 = e.movimientos.flatMap(efectos);
  for (const p of e.pendientes) if (p.pagadoEn) lista2.push([p.pagadoDesde, -p.montoCentavos]);
  return lista2;
}
function calcularSaldosPorCuenta(e) {
  const cuentas = e.cuentas ?? [];
  const mapa = new Map(cuentas.map((c) => [c.id, c.saldoInicial]));
  const def = cuentaPorDefecto(cuentas)?.id;
  if (def === void 0) return mapa;
  for (const [id, delta] of todosLosEfectos(e)) {
    const destino = id !== void 0 && mapa.has(id) ? id : def;
    mapa.set(destino, (mapa.get(destino) ?? 0) + delta);
  }
  return mapa;
}
function calcularSaldo(e) {
  if (e.cuentas && e.cuentas.length > 0) {
    return [...calcularSaldosPorCuenta(e).values()].reduce((s, v) => s + v, 0);
  }
  return (e.config.saldoInicial ?? 0) + todosLosEfectos(e).reduce((s, [, v]) => s + v, 0);
}
function calcularDescuento(bruto, d) {
  return d.tipo === "porcentaje" ? Math.round(bruto * d.valor / 1e4) : d.valor;
}
function totalDescuentos(bruto, ds) {
  return ds.reduce((s, d) => s + calcularDescuento(bruto, d), 0);
}
function calcularNeto(bruto, ds) {
  return Math.max(bruto - totalDescuentos(bruto, ds), 0);
}
var DESCUENTOS_BASE = [
  { clave: "sfs", nombre: "Seguro de salud (SFS)", tipo: "porcentaje", valor: 304 },
  { clave: "afp", nombre: "Pensi\xF3n (AFP)", tipo: "porcentaje", valor: 287 },
  { clave: "isr", nombre: "Impuesto sobre la renta (ISR)", tipo: "monto", valor: 0 },
  { clave: "complementario", nombre: "Seguro complementario", tipo: "monto", valor: 0 },
  { clave: "vida", nombre: "Seguro de vida", tipo: "monto", valor: 0 },
  { clave: "prestamo", nombre: "Pr\xE9stamo descontado de la n\xF3mina", tipo: "monto", valor: 0, esPrestamo: true }
];
function prestamosDeNomina(fuentes) {
  return fuentes.flatMap(
    (f) => (f.descuentos ?? []).filter((d) => d.esPrestamo).map((d) => ({ fuente: f.nombre, nombre: d.nombre, montoCentavos: calcularDescuento(f.brutoCentavos ?? 0, d) }))
  );
}
function cuentaCuentaParaLibre(c) {
  return c.incluirEnLibre ?? c.subtipo !== "inversiones";
}
function calcularSaldoLibre(e) {
  const cuentas = e.cuentas ?? [];
  if (cuentas.length === 0) return calcularSaldo(e);
  const saldos = calcularSaldosPorCuenta(e);
  return cuentas.filter(cuentaCuentaParaLibre).reduce((s, c) => s + (saldos.get(c.id) ?? 0), 0);
}
function repartirQuincena(mensual) {
  const primera = Math.ceil(mensual / 2);
  return [primera, mensual - primera];
}
function montoDelCobro(f, fecha2) {
  if (f.frecuencia === "quincenal" && f.montosQuincena) {
    return Number(fecha2.slice(8)) <= 15 ? f.montosQuincena[0] : f.montosQuincena[1];
  }
  return f.montoCentavos;
}
function siguienteCobro(f, hoy) {
  if (f.frecuencia === "irregular" || !f.proximoCobro) return void 0;
  let c = f.proximoCobro;
  while (c < hoy) c = siguienteVencimiento(c, f.frecuencia);
  return c;
}
function fechaLimiteSugerida(fuentes, hoy) {
  const manana = diaAFecha(diaNumero(hoy) + 1);
  const fechas = fuentes.map((f) => siguienteCobro(f, manana)).filter((x) => x !== void 0);
  return fechas.sort()[0];
}
function calcularPendientes(pendientes, fechaLimite, hoy) {
  let total = 0;
  for (const p of pendientes) {
    if (p.pagadoEn || p.vence > fechaLimite) continue;
    total += p.montoCentavos;
    if (!p.repeticion) continue;
    let f = siguienteVencimiento(p.vence, p.repeticion);
    while (f <= fechaLimite) {
      if (hoy === void 0 || f >= hoy) total += p.montoCentavos;
      f = siguienteVencimiento(f, p.repeticion);
    }
  }
  return total;
}
function prestamosFueraDelPeriodo(pendientes, fechaLimite) {
  return pendientes.filter((p) => !p.pagadoEn && p.clase === "prestamo" && !p.deudaId && p.vence > fechaLimite);
}
function calcularPorPagar(movimientos, medio, referencia) {
  return movimientos.filter((m) => m.medio === medio && (referencia === void 0 || m.referencia === referencia)).reduce((s, m) => {
    if (m.tipo === "gasto") return s + m.montoCentavos;
    if (m.tipo === "pagoCredito") return s - m.montoCentavos;
    return s;
  }, 0);
}
function calcularPorPagarDe(movimientos, medio, referencia) {
  return movimientos.filter((m) => m.medio === medio && (m.referencia ?? null) === referencia).reduce((s, m) => {
    if (m.tipo === "gasto") return s + m.montoCentavos;
    if (m.tipo === "pagoCredito") return s - m.montoCentavos;
    return s;
  }, 0);
}
function calcularAporte(a) {
  const restantes = Math.max(Math.floor(a.aportesRestantes ?? 1), 1);
  const falta = Math.max(a.monto - a.ahorrado, 0);
  return Math.floor((falta + restantes - 1) / restantes);
}
function calcularReservaApartado(a, fechaLimite) {
  if (a.tipo === "negocio") return a.monto;
  if (a.tipo === "anual" && a.vence !== void 0 && a.vence <= fechaLimite) {
    return a.monto;
  }
  return Math.min(a.ahorrado + calcularAporte(a), a.monto);
}
function calcularApartados(apartados, fechaLimite) {
  return apartados.reduce((s, a) => s + calcularReservaApartado(a, fechaLimite), 0);
}
function calcularLibre(e, hoy) {
  const saldo = calcularSaldoLibre(e);
  const saldoTotal = calcularSaldo(e);
  const pendientes = calcularPendientes(e.pendientes, e.config.fechaLimite, hoy);
  const tarjetaPorPagar = calcularPorPagar(e.movimientos, "tarjeta");
  const fiadoPorPagar = calcularPorPagar(e.movimientos, "fiado");
  const apartados = calcularApartados(e.apartados, e.config.fechaLimite);
  const libre = saldo - pendientes - tarjetaPorPagar - fiadoPorPagar - apartados;
  const dias2 = diasHastaLimite(hoy, e.config.fechaLimite);
  return {
    saldo,
    saldoTotal,
    pendientes,
    tarjetaPorPagar,
    fiadoPorPagar,
    apartados,
    libre,
    faltan: libre < 0 ? -libre : 0,
    fechaVencida: dias2 === null,
    dias: dias2,
    guiaDiaria: dias2 !== null && libre > 0 ? Math.floor(libre / dias2) : null
  };
}

// src/dinero.ts
function parsearMonto(texto2) {
  const t = texto2.replace(/RD\$/gi, "").replace(/\s+/g, "");
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(t)) return null;
  const [enteros, decimales = ""] = t.replace(/,/g, "").split(".");
  const centavos = Number(enteros) * 100 + Number(decimales.padEnd(2, "0"));
  if (!Number.isSafeInteger(centavos) || centavos <= 0) return null;
  return centavos;
}
function formatearMonto(c) {
  const signo = c < 0 ? "-" : "";
  const abs = Math.abs(c);
  const pesos2 = Math.floor(abs / 100);
  const cent = abs % 100;
  const miles = String(pesos2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${signo}RD$ ${miles}${cent ? "." + String(cent).padStart(2, "0") : ""}`;
}
var dos = (n) => String(n).padStart(2, "0");
function fechaLocal(d = /* @__PURE__ */ new Date()) {
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}
function sumarDias(f, dias2) {
  const [a, m, d] = f.split("-").map(Number);
  const r = new Date(Date.UTC(a, m - 1, d + dias2));
  return `${r.getUTCFullYear()}-${dos(r.getUTCMonth() + 1)}-${dos(r.getUTCDate())}`;
}
function siguienteFechaDelMes(dia, hoy) {
  const [a, m, d] = hoy.split("-").map(Number);
  const enMes = (anio, mes0) => {
    const ultimo = new Date(Date.UTC(anio, mes0 + 1, 0)).getUTCDate();
    return Date.UTC(anio, mes0, Math.min(dia, ultimo));
  };
  const esteMes = enMes(a, m - 1);
  const candidato = esteMes >= Date.UTC(a, m - 1, d) ? esteMes : enMes(a, m);
  const r = new Date(candidato);
  return `${r.getUTCFullYear()}-${dos(r.getUTCMonth() + 1)}-${dos(r.getUTCDate())}`;
}
function parsearPorcentaje(texto2) {
  const t = texto2.replace("%", "").replace(/\s+/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [enteros, decimales = ""] = t.split(".");
  const bp = Number(enteros) * 100 + Number(decimales.padEnd(2, "0"));
  return bp >= 1 && bp <= 1e4 ? bp : null;
}

// src/estado.ts
var CATEGORIAS_BASE = ["Comida", "Transporte", "Casa", "Alquiler", "Luz", "Internet", "Celular", "Servicios", "Otro"];
var SUBCATEGORIAS_BASE = {
  Comida: ["Supermercado", "Restaurantes", "Delivery"],
  Transporte: ["Combustible", "Pasajes", "Mantenimiento"]
};
var subcategoriasBase = () => Object.fromEntries(Object.entries(SUBCATEGORIAS_BASE).map(([k, v]) => [k, [...v]]));
function crearDatosVacios(hoy) {
  return {
    config: { fechaLimite: sumarDias(hoy, 14), inicioCompleto: false },
    movimientos: [],
    pendientes: [],
    apartados: [],
    creditos: [],
    cuentas: [],
    fuentes: [],
    deudas: [],
    categorias: [...CATEGORIAS_BASE],
    subcategorias: subcategoriasBase(),
    categoriasPareja: [],
    diasSinGasto: []
  };
}
function validarMonto(m) {
  if (!Number.isSafeInteger(m) || m <= 0) throw new Error("El monto debe ser mayor que cero.");
}
function validarFecha(f) {
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(f) && (/* @__PURE__ */ new Date(`${f}T00:00:00Z`)).toISOString().startsWith(f);
  if (!ok) throw new Error("La fecha no es v\xE1lida.");
}
function validarNombre(n) {
  if (!n || !n.trim()) throw new Error("Escribe un nombre.");
}
function validarDia(dia) {
  if (dia !== void 0 && (!Number.isInteger(dia) || dia < 1 || dia > 31)) {
    throw new Error("El d\xEDa debe estar entre 1 y 31.");
  }
}
function idLibre(lista2, id) {
  if (lista2.some((x) => x.id === id)) throw new Error("Ya existe un registro con ese id.");
}
function sinIndefinidos(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== void 0));
}
function validarReferencia(d, medio, referencia) {
  if (referencia === void 0) return;
  const c = d.creditos.find((x) => x.id === referencia);
  if (!c || c.tipo !== medio) throw new Error("La tarjeta o persona elegida no existe.");
}
function validarCuenta(d, cuentaId) {
  if (cuentaId !== void 0 && !d.cuentas.some((c) => c.id === cuentaId)) throw new Error("La cuenta elegida no existe.");
}
function validarPagosCredito(movs) {
  const refs = /* @__PURE__ */ new Set([null, ...movs.map((m) => m.referencia ?? null)]);
  for (const medio of ["tarjeta", "fiado"]) {
    if (calcularPorPagar(movs, medio) < 0) throw new Error("Esta compra ya tiene pagos registrados; quita primero los pagos.");
    for (const ref of refs) {
      if (calcularPorPagarDe(movs, medio, ref) < 0) {
        throw new Error("Esta compra ya tiene pagos registrados; quita primero los pagos.");
      }
    }
  }
}
function sinMarca(dias2, fecha2) {
  return dias2.filter((f) => f !== fecha2);
}
var AMBITOS = ["personal", "pareja"];
function validarAmbito(a) {
  if (a !== void 0 && !AMBITOS.includes(a)) throw new Error("El \xE1mbito debe ser personal o de pareja.");
}
function validarSubcategoria(categoria, sub2) {
  if (sub2 === void 0) return;
  if (!categoria) throw new Error("Para usar una subcategor\xEDa, elige primero la categor\xEDa.");
  const n = sub2.trim();
  if (!n) throw new Error("Escribe un nombre.");
  if (n.length > 30) throw new Error("El nombre es muy largo (m\xE1ximo 30 letras).");
}
function validarCuentaDeGasto(d, medio, cuentaId) {
  if (cuentaId === void 0) return;
  if (medio !== "efectivo") throw new Error("Una compra con tarjeta o fiado no sale de una cuenta todav\xEDa.");
  validarCuenta(d, cuentaId);
}
function agregarGasto(d, g) {
  validarMonto(g.montoCentavos);
  idLibre(d.movimientos, g.id);
  validarReferencia(d, g.medio, g.referencia);
  validarCuentaDeGasto(d, g.medio, g.cuentaId);
  validarAmbito(g.ambito);
  validarSubcategoria(g.categoria, g.subcategoria);
  const m = {
    id: g.id,
    tipo: "gasto",
    montoCentavos: g.montoCentavos,
    fecha: g.fecha,
    medio: g.medio,
    ...g.categoria ? { categoria: g.categoria } : {},
    ...g.subcategoria?.trim() ? { subcategoria: g.subcategoria.trim() } : {},
    ...g.ambito ? { ambito: g.ambito } : {},
    ...g.referencia ? { referencia: g.referencia } : {},
    ...g.cuentaId ? { cuentaId: g.cuentaId } : {}
  };
  return { ...d, movimientos: [...d.movimientos, m], diasSinGasto: sinMarca(d.diasSinGasto, g.fecha) };
}
function editarGasto(d, id, cambios) {
  const actual = d.movimientos.find((m) => m.id === id);
  if (!actual || actual.tipo !== "gasto") throw new Error("No se encontr\xF3 ese gasto.");
  const nuevo = { ...actual, ...cambios };
  if ("medio" in cambios && !("referencia" in cambios)) delete nuevo.referencia;
  if ("medio" in cambios && !("cuentaId" in cambios) && nuevo.medio !== "efectivo") delete nuevo.cuentaId;
  if ("categoria" in cambios && cambios.categoria !== actual.categoria && !("subcategoria" in cambios)) delete nuevo.subcategoria;
  if (!nuevo.categoria) delete nuevo.categoria;
  if (!nuevo.subcategoria) delete nuevo.subcategoria;
  if (!nuevo.ambito) delete nuevo.ambito;
  if (!nuevo.referencia) delete nuevo.referencia;
  if (!nuevo.cuentaId) delete nuevo.cuentaId;
  validarAmbito(nuevo.ambito);
  validarSubcategoria(nuevo.categoria, nuevo.subcategoria);
  validarMonto(nuevo.montoCentavos);
  validarReferencia(d, nuevo.medio ?? "efectivo", nuevo.referencia);
  validarCuentaDeGasto(d, nuevo.medio ?? "efectivo", nuevo.cuentaId);
  const movimientos = d.movimientos.map((m) => m.id === id ? nuevo : m);
  validarPagosCredito(movimientos);
  return { ...d, movimientos, diasSinGasto: sinMarca(d.diasSinGasto, nuevo.fecha) };
}
function borrarMovimiento(d, id) {
  const m = d.movimientos.find((x) => x.id === id);
  if (!m) throw new Error("No se encontr\xF3 ese movimiento.");
  const movimientos = d.movimientos.filter((x) => x.id !== id);
  validarPagosCredito(movimientos);
  return { ...d, movimientos };
}
function marcarSinGasto(d, fecha2) {
  if (d.diasSinGasto.includes(fecha2)) return d;
  if (d.movimientos.some((m) => m.tipo === "gasto" && m.fecha === fecha2)) return d;
  return { ...d, diasSinGasto: [...d.diasSinGasto, fecha2] };
}
function validarPendiente(p) {
  validarNombre(p.nombre);
  validarMonto(p.montoCentavos);
  validarFecha(p.vence);
}
function agregarPendiente(d, p) {
  validarPendiente(p);
  idLibre(d.pendientes, p.id);
  const nuevo = sinIndefinidos({ ...p, nombre: p.nombre.trim() });
  if (!nuevo.repeticion) delete nuevo.repeticion;
  return { ...d, pendientes: [...d.pendientes, nuevo] };
}
function pendienteSinPagar(d, id) {
  const p = d.pendientes.find((x) => x.id === id);
  if (!p) throw new Error("No se encontr\xF3 ese pago pendiente.");
  if (p.pagadoEn) throw new Error("Ese pago ya est\xE1 marcado como pagado.");
  return p;
}
function editarPendiente(d, id, cambios) {
  const actual = pendienteSinPagar(d, id);
  const nuevo = { ...actual, ...cambios };
  if (cambios.nombre !== void 0) nuevo.nombre = cambios.nombre.trim();
  if (!nuevo.repeticion) delete nuevo.repeticion;
  validarPendiente(nuevo);
  return { ...d, pendientes: d.pendientes.map((p) => p.id === id ? nuevo : p) };
}
function borrarPendiente(d, id) {
  pendienteSinPagar(d, id);
  return { ...d, pendientes: d.pendientes.filter((p) => p.id !== id) };
}
function marcarPagado(d, id, hoy, idSiguiente, cuentaId) {
  const p = pendienteSinPagar(d, id);
  validarFecha(hoy);
  validarCuenta(d, cuentaId);
  const pagado = { ...p, pagadoEn: hoy, ...cuentaId ? { pagadoDesde: cuentaId } : {} };
  const lista2 = d.pendientes.map((x) => x.id === id ? pagado : x);
  if (p.repeticion) {
    if (!idSiguiente) throw new Error("Falta el id del siguiente pago.");
    idLibre(lista2, idSiguiente);
    let f = siguienteVencimiento(p.vence, p.repeticion);
    while (f < hoy) f = siguienteVencimiento(f, p.repeticion);
    lista2.push({
      id: idSiguiente,
      nombre: p.nombre,
      montoCentavos: p.montoCentavos,
      vence: f,
      clase: p.clase,
      repeticion: p.repeticion,
      generadoDe: id,
      ...p.deudaId ? { deudaId: p.deudaId } : {}
    });
  }
  return { ...d, pendientes: lista2 };
}
function desmarcarPagado(d, id) {
  const p = d.pendientes.find((x) => x.id === id);
  if (!p || !p.pagadoEn) throw new Error("Ese pago no est\xE1 marcado como pagado.");
  const sucesor = d.pendientes.find((x) => x.generadoDe === id);
  if (sucesor?.pagadoEn) throw new Error("El pago siguiente tambi\xE9n est\xE1 pagado; deshazlo primero.");
  const restaurado = { ...p };
  delete restaurado.pagadoEn;
  delete restaurado.pagadoDesde;
  return {
    ...d,
    pendientes: d.pendientes.filter((x) => x.generadoDe !== id).map((x) => x.id === id ? restaurado : x)
  };
}
function agregarCredito(d, c) {
  validarNombre(c.nombre);
  validarDia(c.diaCorte);
  validarDia(c.diaPago);
  idLibre(d.creditos, c.id);
  return { ...d, creditos: [...d.creditos, { ...c, nombre: c.nombre.trim() }] };
}
function editarCredito(d, id, cambios) {
  const actual = d.creditos.find((c) => c.id === id);
  if (!actual) throw new Error("No se encontr\xF3 esa tarjeta o persona.");
  const nuevo = { ...actual, ...cambios };
  if (nuevo.diaCorte === void 0) delete nuevo.diaCorte;
  if (nuevo.diaPago === void 0) delete nuevo.diaPago;
  validarNombre(nuevo.nombre);
  validarDia(nuevo.diaCorte);
  validarDia(nuevo.diaPago);
  nuevo.nombre = nuevo.nombre.trim();
  return { ...d, creditos: d.creditos.map((c) => c.id === id ? nuevo : c) };
}
function borrarCredito(d, id) {
  if (!d.creditos.some((c) => c.id === id)) throw new Error("No se encontr\xF3 esa tarjeta o persona.");
  if (d.movimientos.some((m) => m.referencia === id)) {
    throw new Error("Tiene compras o pagos registrados; no se puede borrar.");
  }
  const deudas = d.deudas.map((x) => {
    if (x.creditoId !== id) return x;
    const sin = { ...x };
    delete sin.creditoId;
    return sin;
  });
  return { ...d, creditos: d.creditos.filter((c) => c.id !== id), deudas };
}
function pagarCredito(d, p) {
  validarMonto(p.montoCentavos);
  idLibre(d.movimientos, p.id);
  validarReferencia(d, p.medio, p.referencia);
  validarCuenta(d, p.cuentaId);
  const reservado = calcularPorPagarDe(d.movimientos, p.medio, p.referencia ?? null);
  if (p.montoCentavos > reservado) {
    throw new Error("No puedes pagar m\xE1s de lo reservado por compras nuevas.");
  }
  const m = {
    id: p.id,
    tipo: "pagoCredito",
    montoCentavos: p.montoCentavos,
    fecha: p.fecha,
    medio: p.medio,
    ...p.referencia ? { referencia: p.referencia } : {},
    ...p.cuentaId ? { cuentaId: p.cuentaId } : {}
  };
  return { ...d, movimientos: [...d.movimientos, m] };
}
function pagarMixto(d, p) {
  const pend = d.pendientes.find((x) => x.id === p.pendienteId);
  if (pend && pend.clase !== "deudaAnterior") throw new Error("Ese pendiente no es deuda anterior de tarjeta.");
  return pagarCredito(marcarPagado(d, p.pendienteId, p.hoy, p.idSiguiente, p.pago.cuentaId), p.pago);
}
var MAX_IMAGEN = 25e4;
var MAX_FRASE = 80;
var RECORDATORIOS = ["diario", "semanal", "mensual", "nunca"];
var imagenValida = (x) => typeof x === "string" && x.length <= MAX_IMAGEN && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]*$/.test(x);
function validarImagen(x) {
  if (x !== void 0 && !imagenValida(x)) throw new Error("La imagen no es v\xE1lida o pesa demasiado.");
}
function validarApartado(a) {
  validarMonto(a.monto);
  validarImagen(a.imagen);
  if (a.frase !== void 0 && (typeof a.frase !== "string" || a.frase.length > MAX_FRASE)) throw new Error(`La frase puede tener hasta ${MAX_FRASE} caracteres.`);
  if (a.recordatorio !== void 0 && !RECORDATORIOS.includes(a.recordatorio)) throw new Error("La frecuencia del recordatorio no es v\xE1lida.");
  if (a.ultimoRecordatorio !== void 0) validarFecha(a.ultimoRecordatorio);
  if (!Number.isSafeInteger(a.ahorrado) || a.ahorrado < 0) throw new Error("Lo ahorrado no puede ser negativo.");
  if (a.aportesRestantes !== void 0 && (!Number.isInteger(a.aportesRestantes) || a.aportesRestantes < 0)) {
    throw new Error("Los aportes restantes deben ser un n\xFAmero entero, 0 o m\xE1s.");
  }
  if (a.vence !== void 0) validarFecha(a.vence);
  if (a.tipo !== "negocio") validarNombre(a.nombre);
}
function agregarApartado(d, a) {
  validarApartado(a);
  idLibre(d.apartados, a.id);
  if (a.tipo === "negocio" && d.apartados.some((x) => x.tipo === "negocio")) {
    throw new Error("Solo puede haber un apartado para el negocio.");
  }
  return { ...d, apartados: [...d.apartados, a] };
}
function editarApartado(d, id, cambios) {
  const actual = d.apartados.find((a) => a.id === id);
  if (!actual) throw new Error("No se encontr\xF3 ese apartado.");
  const nuevo = { ...actual, ...cambios };
  if (nuevo.vence === void 0) delete nuevo.vence;
  if (nuevo.aportesRestantes === void 0) delete nuevo.aportesRestantes;
  for (const k of ["imagen", "frase", "recordatorio", "ultimoRecordatorio"]) if (nuevo[k] === void 0) delete nuevo[k];
  validarApartado(nuevo);
  return { ...d, apartados: d.apartados.map((a) => a.id === id ? nuevo : a) };
}
function aportarMeta(d, id, monto) {
  const a = d.apartados.find((x) => x.id === id);
  if (!a || a.tipo !== "meta") throw new Error("No se encontr\xF3 esa meta.");
  validarMonto(monto);
  return editarApartado(d, id, { ahorrado: Math.min(a.monto, a.ahorrado + monto) });
}
function marcarRecordatorioVisto(d, id, hoy) {
  return editarApartado(d, id, { ultimoRecordatorio: hoy });
}
function borrarApartado(d, id) {
  if (!d.apartados.some((a) => a.id === id)) throw new Error("No se encontr\xF3 ese apartado.");
  return { ...d, apartados: d.apartados.filter((a) => a.id !== id) };
}
function pagarApartadoAnual(d, id, o) {
  const a = d.apartados.find((x) => x.id === id);
  if (!a || a.tipo !== "anual") throw new Error("Solo se puede pagar un gasto anual.");
  const conGasto = agregarGasto(d, {
    id: o.idMovimiento,
    montoCentavos: a.monto,
    fecha: o.fecha,
    medio: "efectivo",
    categoria: o.categoria,
    cuentaId: o.cuentaId
  });
  return { ...conGasto, apartados: conGasto.apartados.filter((x) => x.id !== id) };
}
function nuevoPeriodo(d, nuevaFecha, hoy) {
  validarFecha(nuevaFecha);
  validarFecha(hoy);
  if (nuevaFecha < hoy) throw new Error("La nueva fecha no puede ser anterior a hoy.");
  const apartados = d.apartados.map((a) => {
    if (a.tipo === "negocio") return a;
    const ahorrado = Math.min(a.ahorrado + calcularAporte(a), a.monto);
    return { ...a, ahorrado, aportesRestantes: Math.max((a.aportesRestantes ?? 1) - 1, 0) };
  });
  return { ...d, apartados, config: { ...d.config, fechaLimite: nuevaFecha } };
}
function recibirDinero(d, r) {
  validarMonto(r.montoCentavos);
  validarFecha(r.fecha);
  idLibre(d.movimientos, r.id);
  validarCuenta(d, r.cuentaId);
  if (r.fuenteId !== void 0) {
    if (r.tipo !== "ingreso") throw new Error("Solo un ingreso viene de una fuente de ingreso.");
    if (!d.fuentes.some((f) => f.id === r.fuenteId)) throw new Error("La fuente de ingreso elegida no existe.");
  }
  if (r.devolucion && (r.tipo === "ingreso" || r.tipo === "reembolso")) {
    throw new Error("Un ingreso o reembolso no se devuelve.");
  }
  if (r.tipo === "prestado" && !r.devolucion) {
    throw new Error("Indica a qui\xE9n y cu\xE1ndo se devolver\xE1 lo prestado.");
  }
  const mov = {
    id: r.id,
    tipo: r.tipo,
    montoCentavos: r.montoCentavos,
    fecha: r.fecha,
    ...r.cuentaId ? { cuentaId: r.cuentaId } : {},
    ...r.fuenteId ? { fuenteId: r.fuenteId } : {}
  };
  let datos = { ...d, movimientos: [...d.movimientos, mov] };
  if (r.devolucion) {
    datos = agregarPendiente(datos, {
      id: r.devolucion.idPendiente,
      nombre: r.devolucion.nombre,
      montoCentavos: r.devolucion.montoCentavos ?? r.montoCentavos,
      vence: r.devolucion.vence,
      clase: r.tipo === "prestado" ? "prestamo" : "san"
    });
  }
  if (r.nuevoPeriodoFecha !== void 0) datos = nuevoPeriodo(datos, r.nuevoPeriodoFecha, r.hoy);
  return datos;
}
function ponerseAlDia(d, o) {
  if (!Number.isSafeInteger(o.saldoRealCentavos) || o.saldoRealCentavos < 0) {
    throw new Error("Escribe cu\xE1nto dinero tienes realmente (0 o m\xE1s).");
  }
  validarFecha(o.fecha);
  idLibre(d.movimientos, o.id);
  validarCuenta(d, o.cuentaId);
  const esperado = o.cuentaId ? calcularSaldosPorCuenta(d).get(o.cuentaId) ?? 0 : calcularSaldo(d);
  const dif = o.saldoRealCentavos - esperado;
  if (dif === 0) return d;
  const m = {
    id: o.id,
    tipo: dif < 0 ? "sinClasificar" : "ajuste",
    montoCentavos: Math.abs(dif),
    fecha: o.fecha,
    ...o.cuentaId ? { cuentaId: o.cuentaId } : {}
  };
  return { ...d, movimientos: [...d.movimientos, m] };
}
var mismoNombre = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function validarSaldoInicial(c) {
  if (!Number.isSafeInteger(c) || c < 0) throw new Error("El dinero que tienes en la cuenta debe ser 0 o m\xE1s.");
}
var SUBTIPOS = ["ahorros", "inversiones", "corriente", "transferencias", "otro"];
function agregarCuenta(d, c) {
  validarNombre(c.nombre);
  if (c.subtipo !== void 0 && !SUBTIPOS.includes(c.subtipo)) throw new Error("El tipo de cuenta no es v\xE1lido.");
  validarAmbito(c.ambito);
  validarSaldoInicial(c.saldoInicialCentavos);
  idLibre(d.cuentas, c.id);
  if (d.cuentas.some((x) => mismoNombre(x.nombre, c.nombre))) throw new Error("Ya tienes una cuenta con ese nombre.");
  const cuenta = sinIndefinidos({
    id: c.id,
    nombre: c.nombre.trim(),
    tipo: c.tipo,
    subtipo: c.subtipo,
    incluirEnLibre: c.incluirEnLibre,
    ambito: c.ambito,
    banco: c.banco?.trim() || void 0,
    saldoInicial: c.saldoInicialCentavos
  });
  return { ...d, cuentas: [...d.cuentas, cuenta] };
}
function editarCuenta(d, id, cambios) {
  const actual = d.cuentas.find((c) => c.id === id);
  if (!actual) throw new Error("No se encontr\xF3 esa cuenta.");
  const nombre = (cambios.nombre ?? actual.nombre).trim();
  validarNombre(nombre);
  if (d.cuentas.some((x) => x.id !== id && mismoNombre(x.nombre, nombre))) throw new Error("Ya tienes una cuenta con ese nombre.");
  const saldoInicial = cambios.saldoInicialCentavos ?? actual.saldoInicial;
  validarSaldoInicial(saldoInicial);
  const banco = "banco" in cambios ? cambios.banco?.trim() || void 0 : actual.banco;
  const incluirEnLibre = "incluirEnLibre" in cambios ? cambios.incluirEnLibre : actual.incluirEnLibre;
  validarAmbito(cambios.ambito);
  const ambito = "ambito" in cambios ? cambios.ambito : actual.ambito;
  validarImagen(cambios.imagen);
  const imagen2 = "imagen" in cambios ? cambios.imagen : actual.imagen;
  const nueva = sinIndefinidos({ ...actual, nombre, banco, saldoInicial, incluirEnLibre, ambito, imagen: imagen2 });
  return { ...d, cuentas: d.cuentas.map((c) => c.id === id ? nueva : c) };
}
function borrarCuenta(d, id) {
  if (!d.cuentas.some((c) => c.id === id)) throw new Error("No se encontr\xF3 esa cuenta.");
  if (d.cuentas.length === 1) throw new Error("Debe quedar al menos una cuenta.");
  const def = cuentaPorDefecto(d.cuentas)?.id;
  const usa = (cuenta) => cuenta === id || cuenta === void 0 && def === id;
  const enMovimientos = d.movimientos.some((m) => {
    if (m.tipo === "transferencia") return m.cuentaId === id || m.cuentaDestinoId === id;
    const afecta = m.tipo !== "gasto" || m.medio !== "tarjeta" && m.medio !== "fiado";
    return afecta && usa(m.cuentaId);
  });
  const enPagos = d.pendientes.some((p) => p.pagadoEn && usa(p.pagadoDesde));
  if (enMovimientos || enPagos) throw new Error("Tiene movimientos registrados; no se puede borrar.");
  return { ...d, cuentas: d.cuentas.filter((c) => c.id !== id) };
}
function transferir(d, t) {
  validarMonto(t.montoCentavos);
  validarFecha(t.fecha);
  idLibre(d.movimientos, t.id);
  validarCuenta(d, t.desdeId);
  validarCuenta(d, t.haciaId);
  if (t.desdeId === t.haciaId) throw new Error("Elige dos cuentas distintas.");
  const m = {
    id: t.id,
    tipo: "transferencia",
    montoCentavos: t.montoCentavos,
    fecha: t.fecha,
    cuentaId: t.desdeId,
    cuentaDestinoId: t.haciaId
  };
  return { ...d, movimientos: [...d.movimientos, m] };
}
var TIPOS_FUENTE = ["sueldo", "propio", "otro"];
var FRECUENCIAS = ["semanal", "quincenal", "mensual", "irregular"];
function validarFuente(f) {
  validarNombre(f.nombre);
  if (!TIPOS_FUENTE.includes(f.tipo)) throw new Error("El tipo de ingreso no es v\xE1lido.");
  if (!FRECUENCIAS.includes(f.frecuencia)) throw new Error("Elige cada cu\xE1nto cobras.");
  if (f.montoCentavos !== void 0) validarMonto(f.montoCentavos);
  if (f.proximoCobro !== void 0) validarFecha(f.proximoCobro);
  if (f.montoMensualCentavos !== void 0) validarMonto(f.montoMensualCentavos);
  if (f.montosQuincena !== void 0) {
    if (f.frecuencia !== "quincenal") throw new Error("Los montos por quincena solo aplican a un ingreso quincenal.");
    if (!Array.isArray(f.montosQuincena) || f.montosQuincena.length !== 2) throw new Error("Escribe el monto de las dos quincenas.");
    f.montosQuincena.forEach(validarMonto);
  }
  if (f.brutoCentavos !== void 0) validarMonto(f.brutoCentavos);
  if (f.descuentos !== void 0) {
    if (f.brutoCentavos === void 0) throw new Error("Escribe tu sueldo bruto para poder descontar.");
    if (new Set(f.descuentos.map((x) => x.id)).size !== f.descuentos.length) throw new Error("Hay descuentos repetidos.");
    for (const x of f.descuentos) {
      validarNombre(x.nombre);
      if (x.tipo !== "porcentaje" && x.tipo !== "monto") throw new Error("El tipo de descuento no es v\xE1lido.");
      if (!Number.isSafeInteger(x.valor) || x.valor <= 0) throw new Error("Cada descuento debe ser mayor que cero.");
      if (x.tipo === "porcentaje" && x.valor > 1e4) throw new Error("Un porcentaje no puede pasar de 100.");
    }
    if (totalDescuentos(f.brutoCentavos, f.descuentos) > f.brutoCentavos) throw new Error("Los descuentos son m\xE1s que tu sueldo.");
  }
}
function agregarFuente(d, f) {
  validarFuente(f);
  idLibre(d.fuentes, f.id);
  return { ...d, fuentes: [...d.fuentes, sinIndefinidos({ ...f, nombre: f.nombre.trim() })] };
}
function editarFuente(d, id, cambios) {
  const actual = d.fuentes.find((f) => f.id === id);
  if (!actual) throw new Error("No se encontr\xF3 esa fuente de ingreso.");
  const nueva = sinIndefinidos({ ...actual, ...cambios });
  validarFuente(nueva);
  nueva.nombre = nueva.nombre.trim();
  return { ...d, fuentes: d.fuentes.map((f) => f.id === id ? nueva : f) };
}
function agregarOtroIngreso(d, id, nombre) {
  const n = nombre.trim();
  validarNombre(n);
  if (d.fuentes.some((f) => f.nombre.trim().toLowerCase() === n.toLowerCase())) throw new Error("Ya tienes un ingreso con ese nombre.");
  return agregarFuente(d, { id, nombre: n, tipo: "otro", frecuencia: "irregular" });
}
function borrarFuente(d, id) {
  if (!d.fuentes.some((f) => f.id === id)) throw new Error("No se encontr\xF3 esa fuente de ingreso.");
  const movimientos = d.movimientos.map((m) => {
    if (m.fuenteId !== id) return m;
    const sin = { ...m };
    delete sin.fuenteId;
    return sin;
  });
  return { ...d, fuentes: d.fuentes.filter((f) => f.id !== id), movimientos };
}
var claseDeDeuda = (t) => t === "tarjeta" ? "deudaAnterior" : "prestamo";
function validarSaldoDeuda(c) {
  if (!Number.isSafeInteger(c) || c < 0) throw new Error("El saldo que debes debe ser 0 o m\xE1s.");
}
function agregarDeuda(d, n) {
  validarNombre(n.nombre);
  validarSaldoDeuda(n.saldoCentavos);
  validarFecha(n.hoy);
  validarDia(n.diaCorte);
  idLibre(d.deudas, n.id);
  let datos = d;
  if (n.cuotaCentavos !== void 0) {
    validarMonto(n.cuotaCentavos);
    if (!n.proximoPago) throw new Error("Falta la fecha del pr\xF3ximo pago.");
    if (!n.idPendiente) throw new Error("Falta el id del pago pendiente.");
  }
  if (n.tipo === "tarjeta") {
    if (!n.idCredito) throw new Error("Falta el id de la tarjeta.");
    datos = agregarCredito(datos, {
      id: n.idCredito,
      nombre: n.nombre,
      tipo: "tarjeta",
      ...n.diaCorte ? { diaCorte: n.diaCorte } : {},
      ...n.proximoPago ? { diaPago: Number(n.proximoPago.slice(8)) } : {}
    });
  }
  const deuda = sinIndefinidos({
    id: n.id,
    tipo: n.tipo,
    nombre: n.nombre.trim(),
    banco: n.banco?.trim() || void 0,
    saldoCentavos: n.saldoCentavos,
    saldoActualizadoEn: n.hoy,
    creditoId: n.tipo === "tarjeta" ? n.idCredito : void 0
  });
  datos = { ...datos, deudas: [...datos.deudas, deuda] };
  if (n.cuotaCentavos !== void 0) {
    datos = agregarPendiente(datos, {
      id: n.idPendiente,
      nombre: n.nombre,
      montoCentavos: n.cuotaCentavos,
      vence: n.proximoPago,
      clase: claseDeDeuda(n.tipo),
      repeticion: n.repeticion,
      deudaId: n.id
    });
  }
  return datos;
}
function editarDeuda(d, id, c) {
  const actual = d.deudas.find((x) => x.id === id);
  if (!actual) throw new Error("No se encontr\xF3 esa deuda.");
  validarFecha(c.hoy);
  const nueva = { ...actual };
  if (c.nombre !== void 0) {
    validarNombre(c.nombre);
    nueva.nombre = c.nombre.trim();
  }
  if ("banco" in c) nueva.banco = c.banco?.trim() || void 0;
  if (c.saldoCentavos !== void 0) {
    validarSaldoDeuda(c.saldoCentavos);
    nueva.saldoCentavos = c.saldoCentavos;
    nueva.saldoActualizadoEn = c.hoy;
  }
  let datos = { ...d, deudas: d.deudas.map((x) => x.id === id ? sinIndefinidos(nueva) : x) };
  const vinculado = datos.pendientes.find((p) => p.deudaId === id && !p.pagadoEn);
  if (c.cuotaCentavos === null) {
    return { ...datos, pendientes: datos.pendientes.filter((p) => !(p.deudaId === id && !p.pagadoEn)) };
  }
  if (vinculado) {
    const cambios = {};
    if (c.cuotaCentavos !== void 0) cambios.montoCentavos = c.cuotaCentavos;
    if (c.proximoPago !== void 0) cambios.vence = c.proximoPago;
    if ("repeticion" in c) cambios.repeticion = c.repeticion;
    if (c.nombre !== void 0) cambios.nombre = nueva.nombre;
    if (Object.keys(cambios).length) datos = editarPendiente(datos, vinculado.id, cambios);
  } else if (c.cuotaCentavos !== void 0) {
    validarMonto(c.cuotaCentavos);
    if (!c.proximoPago) throw new Error("Falta la fecha del pr\xF3ximo pago.");
    if (!c.idPendiente) throw new Error("Falta el id del pago pendiente.");
    datos = agregarPendiente(datos, {
      id: c.idPendiente,
      nombre: nueva.nombre,
      montoCentavos: c.cuotaCentavos,
      vence: c.proximoPago,
      clase: claseDeDeuda(nueva.tipo),
      repeticion: c.repeticion,
      deudaId: id
    });
  }
  return datos;
}
function borrarDeuda(d, id) {
  if (!d.deudas.some((x) => x.id === id)) throw new Error("No se encontr\xF3 esa deuda.");
  const pendientes = d.pendientes.filter((p) => !(p.deudaId === id && !p.pagadoEn)).map((p) => {
    if (p.deudaId !== id) return p;
    const sin = { ...p };
    delete sin.deudaId;
    return sin;
  });
  return { ...d, deudas: d.deudas.filter((x) => x.id !== id), pendientes };
}
var RESERVADAS = /^sin (clasificar|categor[ií]a)$/i;
function validarCategoria(d, nombre, excepto) {
  const n = nombre.trim();
  if (!n) throw new Error("Escribe un nombre.");
  if (n.length > 30) throw new Error("El nombre es muy largo (m\xE1ximo 30 letras).");
  if (RESERVADAS.test(n)) throw new Error("Ese nombre est\xE1 reservado por la app.");
  if (d.categorias.some((c) => c !== excepto && mismoNombre(c, n))) throw new Error("Esa categor\xEDa ya existe.");
  return n;
}
function agregarCategoria(d, nombre) {
  return { ...d, categorias: [...d.categorias, validarCategoria(d, nombre)] };
}
function renombrarCategoria(d, viejo, nuevo) {
  if (!d.categorias.includes(viejo)) throw new Error("No se encontr\xF3 esa categor\xEDa.");
  const n = validarCategoria(d, nuevo, viejo);
  const subcategorias = { ...d.subcategorias };
  if (viejo in subcategorias) {
    subcategorias[n] = subcategorias[viejo];
    delete subcategorias[viejo];
  }
  return {
    ...d,
    categorias: d.categorias.map((c) => c === viejo ? n : c),
    subcategorias,
    categoriasPareja: d.categoriasPareja.map((c) => c === viejo ? n : c),
    movimientos: d.movimientos.map((m) => m.categoria === viejo ? { ...m, categoria: n } : m)
  };
}
function borrarCategoria(d, nombre) {
  if (!d.categorias.includes(nombre)) throw new Error("No se encontr\xF3 esa categor\xEDa.");
  if (d.categorias.length === 1) throw new Error("Debe quedar al menos una categor\xEDa.");
  const subcategorias = { ...d.subcategorias };
  delete subcategorias[nombre];
  return { ...d, categorias: d.categorias.filter((c) => c !== nombre), subcategorias, categoriasPareja: d.categoriasPareja.filter((c) => c !== nombre) };
}
function validarSub(d, categoria, nombre, excepto) {
  if (!d.categorias.includes(categoria)) throw new Error("No se encontr\xF3 esa categor\xEDa.");
  const n = nombre.trim();
  if (!n) throw new Error("Escribe un nombre.");
  if (n.length > 30) throw new Error("El nombre es muy largo (m\xE1ximo 30 letras).");
  if ((d.subcategorias[categoria] ?? []).some((x) => x !== excepto && mismoNombre(x, n))) throw new Error("Esa subcategor\xEDa ya existe.");
  return n;
}
function agregarSubcategoria(d, categoria, nombre) {
  const n = validarSub(d, categoria, nombre);
  return { ...d, subcategorias: { ...d.subcategorias, [categoria]: [...d.subcategorias[categoria] ?? [], n] } };
}
function renombrarSubcategoria(d, categoria, viejo, nuevo) {
  if (!(d.subcategorias[categoria] ?? []).includes(viejo)) throw new Error("No se encontr\xF3 esa subcategor\xEDa.");
  const n = validarSub(d, categoria, nuevo, viejo);
  return {
    ...d,
    subcategorias: { ...d.subcategorias, [categoria]: d.subcategorias[categoria].map((x) => x === viejo ? n : x) },
    movimientos: d.movimientos.map((m) => m.categoria === categoria && m.subcategoria === viejo ? { ...m, subcategoria: n } : m)
  };
}
function borrarSubcategoria(d, categoria, nombre) {
  if (!(d.subcategorias[categoria] ?? []).includes(nombre)) throw new Error("No se encontr\xF3 esa subcategor\xEDa.");
  return { ...d, subcategorias: { ...d.subcategorias, [categoria]: d.subcategorias[categoria].filter((x) => x !== nombre) } };
}
function marcarCategoriaPareja(d, categoria, pareja) {
  if (!d.categorias.includes(categoria)) throw new Error("No se encontr\xF3 esa categor\xEDa.");
  const sin = d.categoriasPareja.filter((c) => c !== categoria);
  return { ...d, categoriasPareja: pareja ? [...sin, categoria] : sin };
}
function ambitoPorDefecto(d, o) {
  if (!d.config.usarPareja) return "personal";
  const cuenta = d.cuentas.find((c) => c.id === o.cuentaId) ?? cuentaPorDefecto(d.cuentas);
  if (cuenta?.ambito === "pareja") return "pareja";
  if (o.categoria && d.categoriasPareja.includes(o.categoria)) return "pareja";
  return "personal";
}
function puedeCompletarInicio(d) {
  if (d.cuentas.length === 0) return { ok: false, error: "Agrega al menos una cuenta (puede ser Efectivo con 0)." };
  return { ok: true };
}
function completarInicio(d, fechaLimite, hoy) {
  const r = puedeCompletarInicio(d);
  if (!r.ok) throw new Error(r.error);
  validarFecha(fechaLimite);
  validarFecha(hoy);
  if (fechaLimite < hoy) throw new Error("La fecha l\xEDmite no puede ser anterior a hoy.");
  return { ...d, config: { ...d.config, fechaLimite, inicioCompleto: true } };
}
function normalizarDatos(raw) {
  const config = { ...raw.config };
  const cuentasRaw = Array.isArray(raw.cuentas) ? raw.cuentas : void 0;
  const esAnterior = config.inicioCompleto === void 0 && (!cuentasRaw || cuentasRaw.length === 0);
  let cuentas = cuentasRaw ?? [];
  if (esAnterior) {
    const saldo = Number.isSafeInteger(config.saldoInicial) ? config.saldoInicial : 0;
    cuentas = [{ id: "efectivo", nombre: "Efectivo", tipo: "efectivo", saldoInicial: saldo }];
    delete config.saldoInicial;
    config.inicioCompleto = true;
  } else if (config.inicioCompleto === void 0) {
    config.inicioCompleto = true;
  }
  const movimientos = Array.isArray(raw.movimientos) ? raw.movimientos : [];
  let categorias;
  if (Array.isArray(raw.categorias)) categorias = raw.categorias;
  else {
    categorias = [...CATEGORIAS_BASE];
    for (const m of movimientos) {
      if (m.categoria && !categorias.some((c) => mismoNombre(c, m.categoria))) categorias.push(m.categoria);
    }
  }
  return {
    config,
    movimientos,
    pendientes: Array.isArray(raw.pendientes) ? raw.pendientes : [],
    apartados: Array.isArray(raw.apartados) ? raw.apartados : [],
    creditos: Array.isArray(raw.creditos) ? raw.creditos : [],
    cuentas,
    fuentes: Array.isArray(raw.fuentes) ? raw.fuentes : [],
    deudas: Array.isArray(raw.deudas) ? raw.deudas : [],
    categorias,
    subcategorias: raw.subcategorias === void 0 ? {} : raw.subcategorias,
    categoriasPareja: raw.categoriasPareja === void 0 ? [] : raw.categoriasPareja,
    diasSinGasto: Array.isArray(raw.diasSinGasto) ? raw.diasSinGasto : []
  };
}

// src/orden.ts
function conOrden(lista2) {
  return lista2.map((x, i) => ({ ...x, _o: i }));
}
function sinOrden(registros) {
  const con = registros.map((r, i) => ({ r, i }));
  con.sort((a, b) => (a.r._o ?? Number.MAX_SAFE_INTEGER) - (b.r._o ?? Number.MAX_SAFE_INTEGER) || a.i - b.i);
  return con.map(({ r }) => {
    const { _o, ...resto } = r;
    void _o;
    return resto;
  });
}

// src/db.ts
var NOMBRE = "finanzas";
var VERSION = 3;
var TIENDAS = ["movimientos", "pendientes", "apartados", "creditos", "cuentas", "fuentes", "deudas"];
function abrir() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(NOMBRE, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("config")) db.createObjectStore("config");
      for (const t of TIENDAS) if (!db.objectStoreNames.contains(t)) db.createObjectStore(t, { keyPath: "id" });
      if (!db.objectStoreNames.contains("diasSinGasto")) db.createObjectStore("diasSinGasto", { keyPath: "fecha" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("No se pudo abrir el almacenamiento."));
  });
}
function pedir(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function cargar() {
  const db = await abrir();
  try {
    const tx = db.transaction(["config", ...TIENDAS, "diasSinGasto"], "readonly");
    const config = await pedir(tx.objectStore("config").get("config"));
    if (!config) return null;
    const categorias = await pedir(tx.objectStore("config").get("categorias"));
    const [movimientos, pendientes, apartados, creditos, cuentas, fuentes, deudas, dias2] = await Promise.all([
      pedir(tx.objectStore("movimientos").getAll()),
      pedir(tx.objectStore("pendientes").getAll()),
      pedir(tx.objectStore("apartados").getAll()),
      pedir(tx.objectStore("creditos").getAll()),
      pedir(tx.objectStore("cuentas").getAll()),
      pedir(tx.objectStore("fuentes").getAll()),
      pedir(tx.objectStore("deudas").getAll()),
      pedir(tx.objectStore("diasSinGasto").getAll())
    ]);
    return normalizarDatos({
      config,
      movimientos: sinOrden(movimientos),
      pendientes: sinOrden(pendientes),
      apartados: sinOrden(apartados),
      creditos: sinOrden(creditos),
      cuentas: sinOrden(cuentas),
      fuentes: sinOrden(fuentes),
      deudas: sinOrden(deudas),
      categorias,
      diasSinGasto: dias2.map((d) => d.fecha)
    });
  } finally {
    db.close();
  }
}
async function guardar(d) {
  const db = await abrir();
  try {
    const tx = db.transaction(["config", ...TIENDAS, "diasSinGasto"], "readwrite");
    const hecho = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("No se pudo guardar."));
    });
    tx.objectStore("config").put(d.config, "config");
    tx.objectStore("config").put(d.categorias, "categorias");
    const listas = { movimientos: d.movimientos, pendientes: d.pendientes, apartados: d.apartados, creditos: d.creditos, cuentas: d.cuentas, fuentes: d.fuentes, deudas: d.deudas };
    for (const t of TIENDAS) {
      const s2 = tx.objectStore(t);
      s2.clear();
      for (const x of conOrden(listas[t])) s2.put(x);
    }
    const s = tx.objectStore("diasSinGasto");
    s.clear();
    for (const fecha2 of d.diasSinGasto) s.put({ fecha: fecha2 });
    await hecho;
  } finally {
    db.close();
  }
}
async function borrarTodo() {
  const db = await abrir();
  try {
    const nombres = ["config", ...TIENDAS, "diasSinGasto"];
    const tx = db.transaction(nombres, "readwrite");
    const hecho = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("No se pudo borrar."));
    });
    for (const n of nombres) tx.objectStore(n).clear();
    await hecho;
  } finally {
    db.close();
  }
}

// src/cifrado.ts
var ITER = 6e5;
var ITER_MIN = 1e5;
var ITER_MAX = 2e6;
var MIN_CLAVE = 8;
var MARCA = "finanzas-rd-prototipo";
var aB64 = (b) => btoa(String.fromCharCode(...b));
var deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
var claveValida = (c) => c.length >= MIN_CLAVE;
async function derivar(clave, sal, iter) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: sal, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function cifrarTexto(texto2, clave) {
  if (!claveValida(clave)) throw new Error(`La contrase\xF1a debe tener al menos ${MIN_CLAVE} caracteres.`);
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await derivar(clave, sal, ITER);
  const datos = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(texto2)));
  return JSON.stringify({ app: MARCA, cifrado: true, version: 1, kdf: "PBKDF2-SHA256", iter: ITER, sal: aB64(sal), iv: aB64(iv), datos: aB64(datos) });
}
function esSobreCifrado(texto2) {
  try {
    const o = JSON.parse(texto2);
    return typeof o === "object" && o !== null && o.cifrado === true && o.app === MARCA && typeof o.datos === "string";
  } catch {
    return false;
  }
}
async function descifrarTexto(sobre, clave) {
  const malo = () => new Error("El archivo no es un respaldo cifrado v\xE1lido.");
  let o;
  try {
    o = JSON.parse(sobre);
  } catch {
    throw malo();
  }
  if (!esSobreCifrado(sobre)) throw malo();
  const { iter, sal, iv, datos } = o;
  if (typeof iter !== "number" || !Number.isInteger(iter) || iter < ITER_MIN || iter > ITER_MAX) throw malo();
  if (typeof sal !== "string" || typeof iv !== "string" || typeof datos !== "string") throw malo();
  let s, v, d;
  try {
    [s, v, d] = [deB64(sal), deB64(iv), deB64(datos)];
  } catch {
    throw malo();
  }
  if (s.length !== 16 || v.length !== 12 || d.length < 16) throw malo();
  try {
    const k = await derivar(clave, s, iter);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: v }, k, d));
  } catch {
    throw new Error("Contrase\xF1a incorrecta o archivo da\xF1ado.");
  }
}

// src/respaldo.ts
var APP = "finanzas-rd-prototipo";
var VERSION2 = 2;
var AVISO = "Este archivo no est\xE1 cifrado: cualquiera que lo abra puede leer tus datos. Gu\xE1rdalo en un lugar privado.";
function serializarRespaldo(d, creadoEn) {
  return JSON.stringify({ app: APP, version: VERSION2, creadoEn, aviso: AVISO, datos: d }, null, 2);
}
var Invalido = class extends Error {
};
var esObjeto = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
var falla = (m) => {
  throw new Invalido(m);
};
function texto(x, campo2, opcional = false) {
  if (x === void 0 && opcional) return void 0;
  if (typeof x !== "string" || !x.trim()) falla(`Falta o es inv\xE1lido: ${campo2}.`);
  return x;
}
function entero(x, campo2, min, opcional = false, max = Number.MAX_SAFE_INTEGER) {
  if (x === void 0 && opcional) return void 0;
  if (typeof x !== "number" || !Number.isSafeInteger(x) || x < min || x > max) falla(`N\xFAmero inv\xE1lido en ${campo2}.`);
  return x;
}
function fecha(x, campo2, opcional = false) {
  if (x === void 0 && opcional) return void 0;
  const ok = typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && (/* @__PURE__ */ new Date(`${x}T00:00:00Z`)).toISOString().startsWith(x);
  if (!ok) falla(`Fecha inv\xE1lida en ${campo2}.`);
  return x;
}
function opcion(x, valores, campo2, opcional = false) {
  if (x === void 0 && opcional) return void 0;
  if (typeof x !== "string" || !valores.includes(x)) falla(`Valor no permitido en ${campo2}.`);
  return x;
}
function booleano(x, campo2) {
  if (x !== void 0 && typeof x !== "boolean") falla(`Valor inv\xE1lido en ${campo2}.`);
  return x;
}
function quincenas(x) {
  if (x === void 0) return void 0;
  if (!Array.isArray(x) || x.length !== 2) return falla("Los montos por quincena no son v\xE1lidos.");
  return [entero(x[0], "primera quincena", 1), entero(x[1], "segunda quincena", 1)];
}
function descuentos(x) {
  if (x === void 0) return void 0;
  return lista(x, "descuentos").map((d) => {
    const tipo = opcion(d.tipo, ["porcentaje", "monto"], "tipo de descuento");
    const valor = entero(d.valor, "valor del descuento", 1, false, tipo === "porcentaje" ? 1e4 : Number.MAX_SAFE_INTEGER);
    return sinVacios({ id: texto(d.id, "id del descuento"), nombre: texto(d.nombre, "nombre del descuento"), tipo, valor, esPrestamo: booleano(d.esPrestamo, "pr\xE9stamo de n\xF3mina") });
  });
}
function imagen(x) {
  if (x === void 0) return void 0;
  if (!imagenValida(x)) falla("Una imagen del respaldo no es v\xE1lida.");
  return x;
}
function frase(x) {
  if (x === void 0) return void 0;
  if (typeof x !== "string" || x.length > MAX_FRASE) falla("Una frase del respaldo no es v\xE1lida.");
  return x;
}
function lista(x, campo2) {
  if (!Array.isArray(x) || x.some((e) => !esObjeto(e))) falla(`${campo2} no es una lista v\xE1lida.`);
  return x;
}
function sinVacios(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== void 0));
}
function idsUnicos(l, campo2) {
  if (new Set(l.map((x) => x.id)).size !== l.length) falla(`Hay ids repetidos en ${campo2}.`);
}
var TIPOS_MOV = ["gasto", "ingreso", "reembolso", "san", "prestado", "pagoCredito", "ajuste", "sinClasificar", "transferencia"];
var MEDIOS = ["efectivo", "tarjeta", "fiado"];
var CLASES = ["consumo", "prestamo", "deudaAnterior", "san"];
var REPS = ["semanal", "quincenal", "mensual"];
function validarDatos(x) {
  if (!esObjeto(x)) return falla("No hay datos en el archivo.");
  const c = x.config;
  if (!esObjeto(c)) return falla("Falta la configuraci\xF3n.");
  if (c.inicioCompleto !== void 0 && typeof c.inicioCompleto !== "boolean") falla("Configuraci\xF3n inv\xE1lida.");
  const config = sinVacios({
    saldoInicial: entero(c.saldoInicial, "saldo inicial", 0, true),
    fechaLimite: fecha(c.fechaLimite, "fecha l\xEDmite"),
    inicioCompleto: c.inicioCompleto,
    pasoInicio: entero(c.pasoInicio, "paso del registro inicial", 1, true, 4),
    usarPareja: booleano(c.usarPareja, "usar pareja"),
    ultimoRespaldo: fecha(c.ultimoRespaldo, "fecha del \xFAltimo respaldo", true)
  });
  const movimientos = lista(x.movimientos, "movimientos").map(
    (m) => sinVacios({
      id: texto(m.id, "id de movimiento"),
      tipo: opcion(m.tipo, TIPOS_MOV, "tipo de movimiento"),
      montoCentavos: entero(m.montoCentavos, "monto", 1),
      fecha: fecha(m.fecha, "fecha de movimiento"),
      categoria: texto(m.categoria, "categor\xEDa", true),
      subcategoria: texto(m.subcategoria, "subcategor\xEDa", true),
      ambito: opcion(m.ambito, ["personal", "pareja"], "\xE1mbito", true),
      medio: opcion(m.medio, MEDIOS, "medio", true),
      referencia: texto(m.referencia, "referencia", true),
      cuentaId: texto(m.cuentaId, "cuenta", true),
      cuentaDestinoId: texto(m.cuentaDestinoId, "cuenta de destino", true),
      fuenteId: texto(m.fuenteId, "fuente de ingreso", true)
    })
  );
  const pendientes = lista(x.pendientes, "pendientes").map(
    (p) => sinVacios({
      id: texto(p.id, "id de pendiente"),
      nombre: texto(p.nombre, "nombre del pendiente"),
      montoCentavos: entero(p.montoCentavos, "monto del pendiente", 1),
      vence: fecha(p.vence, "vencimiento"),
      clase: opcion(p.clase, CLASES, "clase de pendiente"),
      repeticion: opcion(p.repeticion, REPS, "repetici\xF3n", true),
      pagadoEn: fecha(p.pagadoEn, "fecha de pago", true),
      pagadoDesde: texto(p.pagadoDesde, "cuenta de pago", true),
      generadoDe: texto(p.generadoDe, "generadoDe", true),
      deudaId: texto(p.deudaId, "deuda", true)
    })
  );
  const creditos = lista(x.creditos, "cr\xE9ditos").map(
    (k) => sinVacios({
      id: texto(k.id, "id de cr\xE9dito"),
      nombre: texto(k.nombre, "nombre del cr\xE9dito"),
      tipo: opcion(k.tipo, ["tarjeta", "fiado"], "tipo de cr\xE9dito"),
      diaCorte: entero(k.diaCorte, "d\xEDa de corte", 1, true, 31),
      diaPago: entero(k.diaPago, "d\xEDa de pago", 1, true, 31)
    })
  );
  const apartados = lista(x.apartados, "apartados").map(
    (a) => sinVacios({
      id: texto(a.id, "id de apartado"),
      nombre: texto(a.nombre, "nombre del apartado", true),
      tipo: opcion(a.tipo, ["anual", "meta", "negocio"], "tipo de apartado"),
      monto: entero(a.monto, "monto del apartado", 1),
      ahorrado: entero(a.ahorrado, "ahorrado", 0),
      aportePeriodo: entero(a.aportePeriodo, "aporte", 0, true),
      aportesRestantes: entero(a.aportesRestantes, "aportes restantes", 0, true),
      vence: fecha(a.vence, "vencimiento del apartado", true),
      imagen: imagen(a.imagen),
      frase: frase(a.frase),
      recordatorio: opcion(a.recordatorio, RECORDATORIOS, "frecuencia del recordatorio", true),
      ultimoRecordatorio: fecha(a.ultimoRecordatorio, "\xFAltimo recordatorio", true)
    })
  );
  const cuentas = lista(x.cuentas, "cuentas").map(
    (c2) => sinVacios({
      id: texto(c2.id, "id de cuenta"),
      nombre: texto(c2.nombre, "nombre de la cuenta"),
      tipo: opcion(c2.tipo, ["efectivo", "banco"], "tipo de cuenta"),
      subtipo: opcion(c2.subtipo, ["ahorros", "inversiones", "corriente", "transferencias", "otro"], "tipo de cuenta", true),
      incluirEnLibre: booleano(c2.incluirEnLibre, "incluir en el libre"),
      ambito: opcion(c2.ambito, ["personal", "pareja"], "\xE1mbito de la cuenta", true),
      banco: texto(c2.banco, "banco", true),
      imagen: imagen(c2.imagen),
      saldoInicial: entero(c2.saldoInicial, "dinero inicial de la cuenta", 0)
    })
  );
  const fuentes = lista(x.fuentes, "fuentes de ingreso").map(
    (f) => sinVacios({
      id: texto(f.id, "id de fuente"),
      nombre: texto(f.nombre, "nombre de la fuente"),
      tipo: opcion(f.tipo, ["sueldo", "propio", "otro"], "tipo de fuente"),
      montoCentavos: entero(f.montoCentavos, "monto de la fuente", 1, true),
      frecuencia: opcion(f.frecuencia, ["semanal", "quincenal", "mensual", "irregular"], "frecuencia"),
      proximoCobro: fecha(f.proximoCobro, "pr\xF3ximo cobro", true),
      montoMensualCentavos: entero(f.montoMensualCentavos, "monto mensual", 1, true),
      montosQuincena: quincenas(f.montosQuincena),
      brutoCentavos: entero(f.brutoCentavos, "sueldo bruto", 1, true),
      descuentos: descuentos(f.descuentos)
    })
  );
  const deudas = lista(x.deudas, "deudas").map(
    (u) => sinVacios({
      id: texto(u.id, "id de deuda"),
      tipo: opcion(u.tipo, ["tarjeta", "prestamo", "otra"], "tipo de deuda"),
      nombre: texto(u.nombre, "nombre de la deuda"),
      banco: texto(u.banco, "banco", true),
      saldoCentavos: entero(u.saldoCentavos, "saldo de la deuda", 0),
      saldoActualizadoEn: fecha(u.saldoActualizadoEn, "fecha del saldo"),
      creditoId: texto(u.creditoId, "tarjeta de la deuda", true)
    })
  );
  if (!Array.isArray(x.categorias) || x.categorias.some((c2) => typeof c2 !== "string" || !c2.trim() || c2.length > 30)) {
    falla("Las categor\xEDas no son v\xE1lidas.");
  }
  const categorias = x.categorias;
  if (new Set(categorias.map((c2) => c2.trim().toLowerCase())).size !== categorias.length) falla("Hay categor\xEDas repetidas.");
  const subRaw = x.subcategorias;
  if (!esObjeto(subRaw)) falla("Las subcategor\xEDas no son v\xE1lidas.");
  const subcategorias = {};
  for (const [cat, lst] of Object.entries(subRaw)) {
    if (!Array.isArray(lst) || lst.some((v) => typeof v !== "string" || !v.trim() || v.length > 30)) falla("Las subcategor\xEDas no son v\xE1lidas.");
    const l = lst;
    if (new Set(l.map((v) => v.trim().toLowerCase())).size !== l.length) falla("Hay subcategor\xEDas repetidas.");
    subcategorias[cat] = l;
  }
  if (!Array.isArray(x.categoriasPareja) || x.categoriasPareja.some((v) => typeof v !== "string")) falla("Las categor\xEDas de pareja no son v\xE1lidas.");
  const categoriasPareja = x.categoriasPareja;
  if (categorias.length === 0) falla("Debe haber al menos una categor\xEDa.");
  if (!Array.isArray(x.diasSinGasto)) falla("diasSinGasto no es una lista.");
  const diasSinGasto = x.diasSinGasto.map((f) => fecha(f, "d\xEDa sin gasto"));
  idsUnicos(movimientos, "movimientos");
  idsUnicos(pendientes, "pendientes");
  idsUnicos(creditos, "cr\xE9ditos");
  idsUnicos(apartados, "apartados");
  idsUnicos(cuentas, "cuentas");
  idsUnicos(fuentes, "fuentes de ingreso");
  if (fuentes.some((f) => f.montosQuincena && f.frecuencia !== "quincenal")) falla("Los montos por quincena solo aplican a ingresos quincenales.");
  for (const f of fuentes) {
    if (f.descuentos && f.brutoCentavos === void 0) falla("Hay descuentos sin sueldo bruto.");
    if (f.descuentos && f.brutoCentavos !== void 0 && totalDescuentos(f.brutoCentavos, f.descuentos) > f.brutoCentavos) falla("Los descuentos son m\xE1s que el sueldo.");
  }
  idsUnicos(deudas, "deudas");
  if (new Set(cuentas.map((c2) => c2.nombre.trim().toLowerCase())).size !== cuentas.length) falla("Hay cuentas con el mismo nombre.");
  if (config.inicioCompleto !== false && cuentas.length === 0) falla("Falta al menos una cuenta.");
  const hayCuenta = (id) => id === void 0 || cuentas.some((c2) => c2.id === id);
  for (const m of movimientos) {
    if (!hayCuenta(m.cuentaId) || !hayCuenta(m.cuentaDestinoId)) falla("Un movimiento apunta a una cuenta que no existe.");
    if (m.tipo === "transferencia") {
      if (!m.cuentaId || !m.cuentaDestinoId) falla("Una transferencia necesita cuenta de origen y de destino.");
      if (m.cuentaId === m.cuentaDestinoId) falla("Una transferencia usa dos cuentas distintas.");
    } else if (m.cuentaDestinoId !== void 0) falla("Solo una transferencia tiene cuenta de destino.");
    if (m.tipo === "gasto" && m.cuentaId !== void 0 && m.medio !== void 0 && m.medio !== "efectivo") {
      falla("Una compra con tarjeta o fiado no sale de una cuenta.");
    }
    if (m.fuenteId !== void 0 && (m.tipo !== "ingreso" || !fuentes.some((f) => f.id === m.fuenteId))) {
      falla("Un ingreso apunta a una fuente que no existe.");
    }
  }
  for (const p of pendientes) {
    if (!hayCuenta(p.pagadoDesde)) falla("Un pago apunta a una cuenta que no existe.");
    if (p.deudaId !== void 0 && !deudas.some((u) => u.id === p.deudaId)) falla("Un pago apunta a una deuda que no existe.");
  }
  for (const u of deudas) {
    if (u.creditoId !== void 0 && !creditos.some((k) => k.id === u.creditoId)) falla("Una deuda apunta a una tarjeta que no existe.");
  }
  if (apartados.filter((a) => a.tipo === "negocio").length > 1) falla("Hay m\xE1s de un apartado de negocio.");
  for (const m of movimientos) {
    if (m.referencia === void 0) continue;
    const k = creditos.find((c2) => c2.id === m.referencia);
    if (!k || k.tipo !== m.medio) falla("Un movimiento apunta a una tarjeta o persona que no existe.");
  }
  try {
    validarPagosCredito(movimientos);
  } catch {
    falla("Los pagos de tarjeta o fiado superan lo comprado.");
  }
  return { config, movimientos, pendientes, apartados, creditos, cuentas, fuentes, deudas, categorias, subcategorias, categoriasPareja, diasSinGasto };
}
function conCamposNuevos(datos) {
  return { ...datos, subcategorias: datos.subcategorias ?? {}, categoriasPareja: datos.categoriasPareja ?? [] };
}
function leerRespaldo(textoJson) {
  try {
    let j;
    try {
      j = JSON.parse(textoJson);
    } catch {
      return { ok: false, error: "El archivo no es un respaldo v\xE1lido (no se puede leer)." };
    }
    if (!esObjeto(j) || j.app !== APP) return { ok: false, error: "Este archivo no es un respaldo de esta app." };
    if (j.version !== 1 && j.version !== VERSION2) return { ok: false, error: "La versi\xF3n del respaldo no es compatible." };
    if (!esObjeto(j.datos) || !esObjeto(j.datos.config)) return { ok: false, error: "No hay datos en el archivo." };
    return { ok: true, datos: validarDatos(j.version === 1 ? normalizarDatos(j.datos) : conCamposNuevos(j.datos)) };
  } catch (e) {
    return { ok: false, error: e instanceof Invalido ? e.message : "El respaldo no es v\xE1lido." };
  }
}
function celda(v) {
  let s = v;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
var pesos = (c) => (c / 100).toFixed(2);
function exportarCSV(d) {
  const filas = [["tipo", "fecha", "monto", "categoria", "medio", "tarjeta_o_persona", "nombre", "cuenta", "cuenta_destino"]];
  const def = cuentaPorDefecto(d.cuentas)?.id;
  const nombreCuenta = (id) => d.cuentas.find((c) => c.id === (id ?? def))?.nombre ?? "";
  for (const m of d.movimientos) {
    const quien = m.referencia ? d.creditos.find((c) => c.id === m.referencia)?.nombre ?? "" : "";
    const sinCuenta = m.tipo === "gasto" && (m.medio === "tarjeta" || m.medio === "fiado");
    filas.push([m.tipo, m.fecha, pesos(m.montoCentavos), m.categoria ?? "", m.medio ?? "", quien, "", sinCuenta ? "" : nombreCuenta(m.cuentaId), m.cuentaDestinoId ? nombreCuenta(m.cuentaDestinoId) : ""]);
  }
  for (const p of d.pendientes) {
    filas.push([p.pagadoEn ? "pendiente pagado" : "pendiente", p.pagadoEn ?? p.vence, pesos(p.montoCentavos), "", "", "", p.nombre, p.pagadoEn ? nombreCuenta(p.pagadoDesde) : "", ""]);
  }
  return "\uFEFF" + filas.map((f) => f.map(celda).join(",")).join("\r\n") + "\r\n";
}

// src/resumen.ts
function semanaDe(f) {
  const n = diaNumero(f);
  return diaAFecha(n - (n + 3) % 7);
}
var mesDe = (f) => f.slice(0, 7);
function ambitoDeCuenta(d, cuentaId) {
  const c = d.cuentas.find((x) => x.id === cuentaId) ?? cuentaPorDefecto(d.cuentas);
  return c?.ambito ?? "personal";
}
function ambitoDeMovimiento(d, m) {
  if (m.ambito) return m.ambito;
  if (m.tipo === "gasto" && (m.medio === "tarjeta" || m.medio === "fiado")) return "personal";
  return ambitoDeCuenta(d, m.cuentaId);
}
function resumen(d, ambito) {
  const semanas = /* @__PURE__ */ new Map();
  const meses = /* @__PURE__ */ new Map();
  const periodo = (mapa, clave) => {
    let p = mapa.get(clave);
    if (!p) mapa.set(clave, p = { clave, gastos: {}, subgastos: {}, totalGastos: 0, ingresos: 0, reembolsos: 0 });
    return p;
  };
  const aplicar2 = (f, fn) => {
    fn(periodo(semanas, semanaDe(f)));
    fn(periodo(meses, mesDe(f)));
  };
  const gasto = (f, categoria, monto, sub2) => aplicar2(f, (p) => {
    p.gastos[categoria] = (p.gastos[categoria] ?? 0) + monto;
    p.totalGastos += monto;
    const s = sub2 ?? "Sin subcategor\xEDa";
    (p.subgastos[categoria] ??= {})[s] = (p.subgastos[categoria][s] ?? 0) + monto;
  });
  for (const m of d.movimientos) {
    const esGasto = m.tipo === "gasto" || m.tipo === "sinClasificar";
    if (esGasto && ambito && ambitoDeMovimiento(d, m) !== ambito) continue;
    if (m.tipo === "gasto") gasto(m.fecha, m.categoria ?? "Sin categor\xEDa", m.montoCentavos, m.subcategoria);
    else if (m.tipo === "sinClasificar") gasto(m.fecha, "Sin clasificar", m.montoCentavos);
    else if (m.tipo === "ingreso") aplicar2(m.fecha, (p) => p.ingresos += m.montoCentavos);
    else if (m.tipo === "reembolso") aplicar2(m.fecha, (p) => p.reembolsos += m.montoCentavos);
  }
  for (const p of d.pendientes) {
    if (p.pagadoEn && p.clase === "consumo" && (!ambito || ambitoDeCuenta(d, p.pagadoDesde) === ambito)) gasto(p.pagadoEn, "Pagos pendientes", p.montoCentavos);
  }
  for (const mapa of [semanas, meses]) {
    for (const p of mapa.values()) {
      for (const [cat, subs] of Object.entries(p.subgastos)) {
        if (!Object.keys(subs).some((k) => k !== "Sin subcategor\xEDa")) delete p.subgastos[cat];
      }
    }
  }
  const ordenar = (m) => [...m.values()].sort((a, b) => a.clave < b.clave ? 1 : -1);
  return { semanas: ordenar(semanas), meses: ordenar(meses) };
}

// src/vistas.ts
var MAX_ENTEROS = 9;
function aplicarTecla(texto2, tecla) {
  if (tecla === "borrar") return texto2.slice(0, -1);
  if (tecla === ".") {
    if (texto2.includes(".")) return texto2;
    return texto2 === "" ? "0." : texto2 + ".";
  }
  if (!/^[0-9]$/.test(tecla)) return texto2;
  const [enteros, decimales] = texto2.split(".");
  if (decimales !== void 0) return decimales.length >= 2 ? texto2 : texto2 + tecla;
  if (enteros === "0") return tecla;
  if (enteros.length >= MAX_ENTEROS) return texto2;
  return texto2 + tecla;
}
function claveDePago(p) {
  return p.tipo === "cuenta" ? `cuenta:${p.cuentaId}` : `${p.tipo}:${p.referencia ?? "-"}`;
}
function opcionesDePago(d) {
  const op = (texto2, pago, sub2) => ({ clave: claveDePago(pago), texto: texto2, pago, ...sub2 ? { sub: sub2 } : {} });
  const detalleCuenta = (c) => {
    if (c.tipo === "efectivo") return c.nombre.toLowerCase() === "efectivo" ? void 0 : "Efectivo";
    const banco = c.banco && c.banco !== c.nombre ? `${c.banco} \xB7 ` : "";
    return c.subtipo ? `${banco}${etiquetaCuenta(c)}` : `${banco}d\xE9bito o transferencia`;
  };
  const lista2 = d.cuentas.map((c) => op(c.nombre, { tipo: "cuenta", cuentaId: c.id }, detalleCuenta(c)));
  for (const tipo of ["tarjeta", "fiado"]) {
    const propias = d.creditos.filter((c) => c.tipo === tipo);
    const sub2 = tipo === "tarjeta" ? "Tarjeta de cr\xE9dito" : "Fiado (lo pagas despu\xE9s)";
    if (propias.length) lista2.push(...propias.map((c) => op(c.nombre, { tipo, referencia: c.id }, sub2)));
    else lista2.push(op(tipo === "tarjeta" ? "Tarjeta" : "Fiado", { tipo }, sub2));
  }
  return lista2;
}
function pagoDeGasto(d, m) {
  const def = cuentaPorDefecto(d.cuentas)?.id ?? "";
  if (m.medio === "tarjeta" || m.medio === "fiado") {
    const tipo = m.medio;
    if (m.referencia === void 0) return { tipo };
    return d.creditos.some((c) => c.id === m.referencia && c.tipo === tipo) ? { tipo, referencia: m.referencia } : null;
  }
  const id = m.cuentaId ?? def;
  return d.cuentas.some((c) => c.id === id) ? { tipo: "cuenta", cuentaId: id } : null;
}
function pagoPorDefecto(d) {
  const def = cuentaPorDefecto(d.cuentas)?.id ?? "";
  const ultimo = [...d.movimientos].reverse().find((m) => m.tipo === "gasto");
  return ultimo && pagoDeGasto(d, ultimo) || { tipo: "cuenta", cuentaId: def };
}
function gastosFrecuentes(d, max = 4) {
  const vistos = /* @__PURE__ */ new Set();
  const lista2 = [];
  for (const m of [...d.movimientos].reverse()) {
    if (m.tipo !== "gasto") continue;
    const pago = pagoDeGasto(d, m);
    if (!pago) continue;
    const clave = `${m.categoria ?? ""}|${m.montoCentavos}|${claveDePago(pago)}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    lista2.push({ ...m.categoria ? { categoria: m.categoria } : {}, montoCentavos: m.montoCentavos, pago });
    if (lista2.length >= max) break;
  }
  return lista2;
}
function categoriaPorDefecto(d) {
  const ultimo = [...d.movimientos].reverse().find((m) => m.tipo === "gasto" && m.categoria);
  return ultimo?.categoria && d.categorias.includes(ultimo.categoria) ? ultimo.categoria : void 0;
}
var mesAnterior = (mes) => {
  const [a, m] = mes.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
};
var mesSiguiente = (mes) => {
  const [a, m] = mes.split("-").map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
};
var TITULOS = {
  reembolso: "Reembolso",
  san: "Dinero de un san",
  prestado: "Prestado",
  ajuste: "Ajuste",
  sinClasificar: "Sin clasificar",
  transferencia: "Transferencia"
};
function itemsDe(d) {
  const def = cuentaPorDefecto(d.cuentas)?.id;
  const cuenta = (id) => d.cuentas.find((c) => c.id === (id ?? def))?.nombre ?? "";
  const credito = (id) => id ? d.creditos.find((c) => c.id === id)?.nombre : void 0;
  const desdeMov = (m) => {
    let titulo;
    let detalle;
    let efecto = "neutro";
    if (m.tipo === "gasto") {
      efecto = "gasto";
      titulo = `${m.categoria ?? "Sin categor\xEDa"}${m.categoria && m.subcategoria ? ` \xB7 ${m.subcategoria}` : ""}`;
      detalle = `${m.medio === "tarjeta" || m.medio === "fiado" ? credito(m.referencia) ?? (m.medio === "tarjeta" ? "Tarjeta" : "Fiado") : cuenta(m.cuentaId)}${m.ambito === "pareja" ? " \xB7 De pareja" : ""}`;
    } else if (m.tipo === "ingreso") {
      efecto = "ingreso";
      titulo = d.fuentes.find((f) => f.id === m.fuenteId)?.nombre ?? "Ingreso";
      detalle = cuenta(m.cuentaId);
    } else if (m.tipo === "pagoCredito") {
      titulo = m.medio === "fiado" ? "Pago de fiado" : "Pago de tarjeta";
      detalle = `${cuenta(m.cuentaId)}${credito(m.referencia) ? ` \u2192 ${credito(m.referencia)}` : ""}`;
    } else if (m.tipo === "transferencia") {
      titulo = TITULOS.transferencia;
      detalle = `${cuenta(m.cuentaId)} \u2192 ${cuenta(m.cuentaDestinoId)}`;
    } else {
      if (m.tipo === "sinClasificar") efecto = "gasto";
      titulo = TITULOS[m.tipo];
      detalle = cuenta(m.cuentaId);
    }
    return { id: m.id, origen: "movimiento", fecha: m.fecha, titulo, detalle, montoCentavos: m.montoCentavos, efecto, tipo: m.tipo };
  };
  return [
    ...d.movimientos.map(desdeMov),
    ...d.pendientes.filter((p) => p.pagadoEn).map((p) => ({
      id: p.id,
      origen: "pendiente",
      fecha: p.pagadoEn,
      titulo: p.nombre,
      detalle: cuenta(p.pagadoDesde),
      montoCentavos: p.montoCentavos,
      efecto: p.clase === "consumo" ? "gasto" : "neutro",
      tipo: "pendiente"
    }))
  ];
}
function movimientosDelMes(d, mes) {
  const todos = itemsDe(d);
  const delMes = todos.map((x, i) => ({ x, i })).filter(({ x }) => x.fecha.startsWith(mes));
  delMes.sort((a, b) => a.x.fecha === b.x.fecha ? b.i - a.i : a.x.fecha < b.x.fecha ? 1 : -1);
  const dias2 = [];
  for (const { x } of delMes) {
    const ultimo = dias2.at(-1);
    if (ultimo && ultimo.fecha === x.fecha) ultimo.items.push(x);
    else dias2.push({ fecha: x.fecha, items: [x] });
  }
  const suma = (e) => delMes.filter(({ x }) => x.efecto === e).reduce((s, { x }) => s + x.montoCentavos, 0);
  const ingresos = suma("ingreso");
  const gastos = suma("gasto");
  return { dias: dias2, ingresos, gastos, total: ingresos - gastos };
}
var PASOS_INICIO = 4;
function pasoInicial(d) {
  if (d.cuentas.length === 0) return 1;
  const p = d.config.pasoInicio ?? 1;
  return Math.min(Math.max(Math.trunc(p), 1), PASOS_INICIO);
}
function gastoDelPeriodo(d, hoy) {
  const lunes = semanaDe(hoy);
  let h2 = 0;
  let sem = 0;
  for (const i of itemsDe(d)) {
    if (i.efecto !== "gasto" || i.fecha > hoy) continue;
    if (i.fecha === hoy) h2 += i.montoCentavos;
    if (i.fecha >= lunes) sem += i.montoCentavos;
  }
  return { hoy: h2, semana: sem };
}
function recordatorio(d, hoy) {
  const fechas = [...d.movimientos.map((m) => m.fecha), ...d.diasSinGasto, ...d.pendientes.flatMap((p) => p.pagadoEn ? [p.pagadoEn] : [])];
  if (fechas.includes(hoy)) return null;
  const ultimo = fechas.filter((f) => f < hoy).sort().at(-1);
  const dias2 = ultimo ? diaNumero(hoy) - diaNumero(ultimo) : 0;
  if (dias2 >= 3) {
    return { tipo: "atrasado", dias: dias2, texto: `Hace ${dias2} d\xEDas que no registras nada. Si te cuesta recordarlo todo, usa "Ponerme al d\xEDa" y listo.` };
  }
  return { tipo: "hoy", dias: dias2, texto: "\xBFGastaste algo hoy? An\xF3talo, o marca que hoy no gastaste." };
}
function textoDePago(d, p) {
  return opcionesDePago(d).find((o) => o.clave === claveDePago(p))?.texto ?? "";
}
var FORMAS_DE_PAGO = [
  { clave: "efectivo", texto: "Efectivo", descripcion: "Dinero en mano" },
  { clave: "ahorros", texto: "Cuenta de ahorros", descripcion: "D\xE9bito o transferencia" },
  { clave: "inversiones", texto: "Inversiones", descripcion: "Dinero que no piensas gastar" },
  { clave: "corriente", texto: "Cuenta corriente", descripcion: "D\xE9bito, cheque o transferencia" },
  { clave: "transferencias", texto: "Transferencias", descripcion: "Cuenta que usas para transferir" },
  { clave: "tarjeta", texto: "Tarjeta de cr\xE9dito", descripcion: "Lo pagas despu\xE9s" },
  { clave: "otro", texto: "Otra", descripcion: "Ponle el nombre que quieras" }
];
var pideBanco = (t) => t !== "efectivo" && t !== "otro";
var PALABRA = { efectivo: "Efectivo", ahorros: "Ahorros", inversiones: "Inversiones", corriente: "Corriente", transferencias: "Transferencias", tarjeta: "Tarjeta", otro: "" };
function nombreSugerido(t, banco) {
  if (t === "efectivo" || t === "otro") return PALABRA[t];
  return banco ? `${PALABRA[t]} ${banco}` : PALABRA[t];
}
function necesitaRespaldo(d, hoy) {
  const registros = d.movimientos.length + d.pendientes.filter((p) => p.pagadoEn).length;
  if (registros < 5) return null;
  const ultimo = d.config.ultimoRespaldo;
  if (!ultimo) {
    return { dias: null, texto: "Nunca has guardado un respaldo. Tus datos viven solo en este tel\xE9fono: guarda una copia en un lugar seguro." };
  }
  const dias2 = diaNumero(hoy) - diaNumero(ultimo);
  if (dias2 < 7) return null;
  return { dias: dias2, texto: `Hace ${dias2} d\xEDas que no haces un respaldo. Guardar una copia toma un minuto.` };
}
var TAMANOS_LETRA = [
  { clave: "normal", texto: "Normal", pxBase: 18 },
  { clave: "grande", texto: "Grande", pxBase: 22 },
  { clave: "muygrande", texto: "Muy grande", pxBase: 26 }
];
function tamanoDeLetra(clave) {
  return TAMANOS_LETRA.find((t) => t.clave === clave) ?? TAMANOS_LETRA[0];
}
function porcentajesEnteros(valores) {
  const total = valores.reduce((a, b) => a + b, 0);
  if (total <= 0) return valores.map(() => 0);
  const exactos = valores.map((v) => v * 100 / total);
  const base = exactos.map(Math.floor);
  const falta = 100 - base.reduce((a, b) => a + b, 0);
  const orden = exactos.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; k < falta; k++) base[orden[k].i]++;
  return base;
}
function distribucionDinero(d) {
  const saldos = calcularSaldosPorCuenta(d);
  const con = d.cuentas.map((c) => ({ c, valor: saldos.get(c.id) ?? 0 })).filter((x) => x.valor > 0).sort((a, b) => b.valor - a.valor);
  const pct = porcentajesEnteros(con.map((x) => x.valor));
  return con.map((x, i) => ({ id: x.c.id, nombre: x.c.nombre, valor: x.valor, porcentaje: pct[i], cuentaParaLibre: cuentaCuentaParaLibre(x.c) }));
}
function distribucionPorTipo(d) {
  const saldos = calcularSaldosPorCuenta(d);
  const grupos = /* @__PURE__ */ new Map();
  for (const c of d.cuentas) {
    const v = saldos.get(c.id) ?? 0;
    if (v <= 0) continue;
    const e = etiquetaCuenta(c);
    const g = grupos.get(e) ?? { valor: 0, libre: true };
    grupos.set(e, { valor: g.valor + v, libre: g.libre && cuentaCuentaParaLibre(c) });
  }
  const con = [...grupos.entries()].sort((a, b) => b[1].valor - a[1].valor);
  const pct = porcentajesEnteros(con.map(([, g]) => g.valor));
  return con.map(([nombre, g], i) => ({ id: nombre, nombre, valor: g.valor, porcentaje: pct[i], cuentaParaLibre: g.libre }));
}
function gastosPorCategoria(d, mes, max = 6) {
  const periodo = resumen(d).meses.find((m) => m.clave === mes);
  if (!periodo || periodo.totalGastos === 0) return { total: 0, items: [] };
  let filas = Object.entries(periodo.gastos).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  if (filas.length > max) {
    const resto = filas.slice(max - 1).reduce((s, [, v]) => s + v, 0);
    filas = [...filas.slice(0, max - 1), ["Otras", resto]];
  }
  const pct = porcentajesEnteros(filas.map(([, v]) => v));
  return { total: periodo.totalGastos, items: filas.map(([categoria, valor], i) => ({ categoria, valor, porcentaje: pct[i] })) };
}
var dias = (n) => `${n} ${n === 1 ? "d\xEDa" : "d\xEDas"}`;
function estadoDeuda(d, u, hoy) {
  const cuota = d.pendientes.filter((p) => p.deudaId === u.id && !p.pagadoEn).sort((a, b) => a.vence < b.vence ? -1 : 1)[0];
  if (!cuota) return { estado: "sinCuota", dias: null, texto: "Sin cuota registrada" };
  const falta = diaNumero(cuota.vence) - diaNumero(hoy);
  if (falta < 0) return { estado: "vencida", dias: -falta, texto: `Vencida hace ${dias(-falta)}` };
  if (falta === 0) return { estado: "porVencer", dias: 0, texto: "Vence hoy" };
  if (falta <= 7) return { estado: "porVencer", dias: falta, texto: `Vence en ${dias(falta)}` };
  return { estado: "alDia", dias: falta, texto: `Al d\xEDa \xB7 pr\xF3ximo pago en ${dias(falta)}` };
}
function resumenDeudas(d, hoy) {
  const r = { total: 0, vencidas: 0, porVencer: 0, alDia: 0, sinCuota: 0 };
  for (const u of d.deudas) {
    r.total += u.saldoCentavos;
    const e = estadoDeuda(d, u, hoy).estado;
    if (e === "vencida") r.vencidas++;
    else r[e]++;
  }
  return r;
}
function gastosPorAmbito(d, mes) {
  const total = (a) => resumen(d, a).meses.find((m) => m.clave === mes)?.totalGastos ?? 0;
  return { personal: total("personal"), pareja: total("pareja") };
}
function tamanoReducido(ancho, alto, max) {
  const mayor = Math.max(ancho, alto);
  if (mayor <= max) return [ancho, alto];
  const f = max / mayor;
  return [Math.max(1, Math.round(ancho * f)), Math.max(1, Math.round(alto * f))];
}
function progresoMeta(a) {
  const lograda = a.ahorrado >= a.monto;
  const bruto = Math.floor(a.ahorrado * 100 / a.monto);
  const porcentaje = lograda ? 100 : a.ahorrado > 0 ? Math.max(1, bruto) : 0;
  return { porcentaje, falta: Math.max(0, a.monto - a.ahorrado), lograda };
}
var DIAS_RECORDATORIO = { diario: 1, semanal: 7, mensual: 30 };
function metasPorRecordar(d, hoy) {
  return d.apartados.filter((a) => {
    if (a.tipo !== "meta" || !a.recordatorio || a.recordatorio === "nunca" || progresoMeta(a).lograda) return false;
    return a.ultimoRecordatorio === void 0 || sumarDias(a.ultimoRecordatorio, DIAS_RECORDATORIO[a.recordatorio]) <= hoy;
  });
}

// src/pin.ts
var ITER2 = 2e5;
var aB642 = (b) => btoa(String.fromCharCode(...b));
var deB642 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
var pinValido = (pin) => /^\d{4,6}$/.test(pin);
async function huella(pin, sal, iter) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: sal, iterations: iter, hash: "SHA-256" }, base, 256);
  return aB642(new Uint8Array(bits));
}
async function crearPin(pin) {
  if (!pinValido(pin)) throw new Error("El PIN debe tener de 4 a 6 n\xFAmeros.");
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return { sal: aB642(sal), hash: await huella(pin, sal, ITER2), iter: ITER2 };
}
async function verificarPin(pin, r) {
  if (!pinValido(pin)) return false;
  try {
    const h2 = await huella(pin, deB642(r.sal), r.iter);
    let dif = h2.length ^ r.hash.length;
    for (let i = 0; i < h2.length; i++) dif |= h2.charCodeAt(i) ^ (r.hash.charCodeAt(i) || 0);
    return dif === 0;
  } catch {
    return false;
  }
}
function esperaTrasFallos(fallos) {
  if (fallos < 5) return 0;
  return Math.min(3e4 * 2 ** (fallos - 5), 15 * 6e4);
}

// src/ui/base.ts
var app = { datos: null, vista: { t: "hoy" }, aviso: null };
var pintar = () => {
};
var registrarPintar = (f) => pintar = f;
var alLlegarFn = null;
var alLlegar = (f) => {
  alLlegarFn = f;
};
var render = () => {
  pintar();
  alLlegarFn = null;
};
function ir(v) {
  app.vista = v;
  alLlegarFn = null;
  pintar();
  window.scrollTo(0, 0);
  const f = alLlegarFn;
  alLlegarFn = null;
  f?.();
}
function h(tag, props = {}, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === void 0 || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, String(v));
  }
  for (const x of hijos) if (x) el.append(x);
  return el;
}
function poner(el, ...hijos) {
  el.replaceChildren(...hijos.filter((x) => !!x));
}
var ICONOS = {
  hoy: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10",
  cuentas: "M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zm0 0V6a2 2 0 0 1 2-2h11M16 14h2",
  pagos: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4",
  mas: "M5 12h.01M12 12h.01M19 12h.01",
  atras: "M15 5l-7 7 7 7",
  adelante: "M9 5l7 7-7 7",
  cerrar: "M6 6l12 12M18 6L6 18",
  suma: "M12 5v14M5 12h14",
  borrar: "M9 6h11v12H9L3 12l6-6zM12 10l4 4M16 10l-4 4",
  check: "M5 12l5 5 9-10"
};
function icono(nombre) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "ico");
  svg.setAttribute("aria-hidden", "true");
  if (nombre === "mas") svg.setAttribute("style", "stroke-width:4");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", ICONOS[nombre]);
  svg.append(p);
  return svg;
}
function encabezado(titulo, atras) {
  return h(
    "div",
    { className: "encabezado" },
    atras && h(
      "button",
      { type: "button", className: "atras", "aria-label": "Atr\xE1s", onclick: () => typeof atras === "function" ? atras() : ir(atras) },
      icono("atras"),
      "Atr\xE1s"
    ),
    h("h1", {}, titulo)
  );
}
function segmentos(items) {
  return h(
    "div",
    { className: "segmentos", role: "group", "aria-label": "Tipo de movimiento" },
    ...items.map(
      (i) => h("button", { type: "button", className: i.activo ? "activo" : "", "aria-pressed": String(i.activo), onclick: () => !i.activo && ir(i.vista) }, i.texto)
    )
  );
}
var contador = 0;
function campo(texto2, control, ayuda) {
  const objetivo = control.matches("input,select,textarea") ? control : control.querySelector("input,select,textarea");
  objetivo.id ||= `campo${++contador}`;
  return h(
    "div",
    { className: "campo" },
    h("label", { htmlFor: objetivo.id }, texto2),
    control,
    ayuda && h("p", { className: "nota" }, ayuda)
  );
}
function campoMonto(valor = "") {
  return h("input", { type: "text", inputMode: "decimal", autocomplete: "off", placeholder: "0", value: valor });
}
var conSigno = (c) => h("div", { className: "monto" }, h("span", { "aria-hidden": "true" }, "RD$"), c);
function seleccion(opciones, valor = "") {
  const s = h("select", {});
  for (const o of opciones) s.append(h("option", { value: o.valor, selected: o.valor === valor }, o.texto));
  return s;
}
function campoToque(etiqueta, valor, alPulsar, opciones = {}) {
  return h(
    "button",
    { type: "button", className: "campo-toque" + (opciones.activo ? " activo" : ""), onclick: alPulsar },
    h("span", { className: "et" }, etiqueta),
    h("span", { className: "val" + (valor ? "" : " vacio") }, valor || opciones.vacio || "Elegir"),
    icono("adelante")
  );
}
function pesosATexto(centavos) {
  return String(centavos / 100);
}
var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
var DIAS = ["domingo", "lunes", "martes", "mi\xE9rcoles", "jueves", "viernes", "s\xE1bado"];
function fechaLarga(f) {
  const [, m, d] = f.split("-").map(Number);
  return `${d} de ${MESES[m - 1]}`;
}
function fechaConDia(f) {
  const [a, m, d] = f.split("-").map(Number);
  return `${DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]} ${fechaLarga(f)}`;
}
function nombreDeMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  return `${MESES[m - 1]} ${a}`;
}
function nuevoId() {
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
var mensajeError = (e, defecto = "No se pudo completar.") => e instanceof Error ? e.message : defecto;
function abrirHoja(titulo, contenido, alCerrar) {
  const previo = document.activeElement;
  const fondo = h("div", { className: "fondo-hoja" });
  const botonCerrar = h("button", { type: "button", "aria-label": "Cerrar", onclick: () => cerrar() }, icono("cerrar"));
  const hoja = h(
    "div",
    { className: "hoja", role: "dialog", "aria-modal": "true", "aria-label": titulo },
    h("div", { className: "hoja-cab" }, h("h2", {}, titulo), botonCerrar),
    contenido
  );
  fondo.append(hoja);
  fondo.addEventListener("click", (e) => e.target === fondo && cerrar());
  const teclas = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      cerrar();
    } else if (e.key === "Tab") {
      const f = [...hoja.querySelectorAll("button, input, select")].filter((x) => !x.hasAttribute("disabled"));
      if (!f.length) return;
      const primero = f[0];
      const ultimo = f[f.length - 1];
      if (e.shiftKey && document.activeElement === primero) e.preventDefault(), ultimo.focus();
      else if (!e.shiftKey && document.activeElement === ultimo) e.preventDefault(), primero.focus();
    }
  };
  document.addEventListener("keydown", teclas);
  document.body.append(fondo);
  document.body.style.overflow = "hidden";
  (hoja.querySelector(".baldosa.activo, .baldosa, .teclado button") ?? botonCerrar).focus();
  function cerrar() {
    if (!fondo.isConnected) return;
    document.removeEventListener("keydown", teclas);
    fondo.remove();
    document.body.style.overflow = "";
    if (previo?.isConnected) previo.focus();
    alCerrar?.();
  }
  return { cerrar };
}
function elegirOpcion(o) {
  const cuadricula = h("div", { className: "baldosas" });
  const hoja = abrirHoja(o.titulo, cuadricula);
  for (const op of o.opciones) {
    cuadricula.append(
      h(
        "button",
        {
          type: "button",
          className: "baldosa" + (op.clave === o.seleccionada ? " activo" : ""),
          "aria-pressed": String(op.clave === o.seleccionada),
          onclick: () => (hoja.cerrar(), o.alElegir(op.clave))
        },
        op.texto,
        op.sub && h("small", {}, op.sub)
      )
    );
  }
  if (o.agregar) {
    const a = o.agregar;
    cuadricula.append(h("button", { type: "button", className: "baldosa mas", onclick: () => (hoja.cerrar(), a.alPulsar()) }, `+ ${a.texto}`));
  }
}
function formatearEscrito(texto2) {
  const [e, dec] = texto2.split(".");
  const miles = (e || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `RD$ ${miles}${dec !== void 0 ? "." + dec : ""}`;
}
function abrirTeclado(o) {
  let texto2 = o.valor;
  const pantalla2 = h("p", { className: "pantalla-teclado monto-grande", "aria-live": "polite" });
  const pintarPantalla = () => pantalla2.textContent = formatearEscrito(texto2);
  const teclado = h("div", { className: "teclado" });
  const contenido = h("div", {}, pantalla2, teclado);
  const hoja = abrirHoja(o.titulo, contenido);
  const aceptar = () => (hoja.cerrar(), o.alAceptar(texto2));
  const pulsar = (t) => {
    texto2 = aplicarTecla(texto2, t);
    pintarPantalla();
  };
  const tecla = (t, etiqueta, clase = "", aria) => h("button", { type: "button", className: clase, "aria-label": aria, onclick: () => pulsar(t) }, etiqueta);
  teclado.append(
    tecla("7", "7"),
    tecla("8", "8"),
    tecla("9", "9"),
    h("button", { type: "button", "aria-label": "Borrar", onclick: () => pulsar("borrar") }, icono("borrar")),
    tecla("4", "4"),
    tecla("5", "5"),
    tecla("6", "6"),
    tecla(".", ".", "", "Punto decimal"),
    tecla("1", "1"),
    tecla("2", "2"),
    tecla("3", "3"),
    h("button", { type: "button", className: "primario ok", onclick: aceptar }, "OK"),
    tecla("0", "0", "cero")
  );
  contenido.addEventListener("keydown", (e) => {
    const k = e.key;
    if (/^[0-9]$/.test(k)) pulsar(k);
    else if (k === "." || k === ",") pulsar(".");
    else if (k === "Backspace") pulsar("borrar");
    else if (k === "Enter") {
      e.preventDefault();
      aceptar();
    } else return;
    e.stopPropagation();
  });
  pintarPantalla();
}
var avisoTimer;
async function aplicar(nuevo, mensaje) {
  const previo = app.datos;
  try {
    await guardar(nuevo);
  } catch {
    mostrarAviso("No se pudo guardar. Tus datos anteriores siguen intactos.", null);
    return false;
  }
  app.datos = nuevo;
  if (mensaje) mostrarAviso(mensaje, previo);
  return true;
}
function mostrarAviso(texto2, previo, accion) {
  app.aviso = { texto: texto2, previo, accion };
  window.clearTimeout(avisoTimer);
  avisoTimer = window.setTimeout(() => {
    app.aviso = null;
    document.querySelector(".aviso")?.remove();
  }, 1e4);
  render();
}
async function deshacer() {
  const previo = app.aviso?.previo;
  if (!previo) return;
  app.aviso = null;
  window.clearTimeout(avisoTimer);
  try {
    await guardar(previo);
    app.datos = previo;
  } catch {
    mostrarAviso("No se pudo deshacer.", null);
    return;
  }
  render();
}
function confirmar(titulo, texto2, botonSi, peligro = true) {
  return new Promise((resolver) => {
    let decidido = false;
    const fin = (v) => {
      if (decidido) return;
      decidido = true;
      hoja.cerrar();
      resolver(v);
    };
    const cuerpo = h(
      "div",
      {},
      h("p", {}, texto2),
      h(
        "div",
        { className: "bloque-botones" },
        h("button", { type: "button", className: peligro ? "peligro" : "primario", onclick: () => fin(true) }, botonSi),
        h("button", { type: "button", onclick: () => fin(false) }, "Cancelar")
      )
    );
    const hoja = abrirHoja(titulo, cuerpo, () => fin(false));
    cuerpo.querySelector("button.peligro, button.primario")?.focus();
  });
}
function pedirTexto(o) {
  const entrada = h("input", { type: "text", autocomplete: "off", value: o.valor ?? "" });
  const err = h("p", { role: "alert", className: "error" });
  const cuerpo = h(
    "form",
    {
      onsubmit: (e) => {
        e.preventDefault();
        const r = o.alAceptar(entrada.value);
        if (typeof r === "string") err.textContent = r;
        else hoja.cerrar();
      }
    },
    campo(o.etiqueta, entrada),
    err,
    h("button", { type: "submit", className: "primario" }, o.boton ?? "Guardar")
  );
  const hoja = abrirHoja(o.titulo, cuerpo);
  entrada.focus();
}
function baldosasElegir(opciones, inicial, alCambiar, etiqueta) {
  let valor = inicial;
  const caja = h("div", { className: "baldosas", role: "group", "aria-label": etiqueta });
  const pintar3 = () => caja.replaceChildren(
    ...opciones.map(
      (o) => h(
        "button",
        {
          type: "button",
          className: "baldosa" + (o.clave === valor ? " activo" : ""),
          "aria-pressed": String(o.clave === valor),
          onclick: () => {
            valor = o.clave;
            pintar3();
            alCambiar?.(o.clave);
          }
        },
        o.texto,
        o.sub && h("small", {}, o.sub)
      )
    )
  );
  pintar3();
  return { el: caja, valor: () => valor };
}
var CLAVE_LETRA = "tamanoLetra";
function leerTamanoLetra() {
  try {
    return localStorage.getItem(CLAVE_LETRA);
  } catch {
    return null;
  }
}
function aplicarTamanoLetra(clave, guardar2 = false) {
  const t = tamanoDeLetra(clave);
  document.documentElement.style.fontSize = `${16 * t.pxBase / 18}px`;
  if (!guardar2) return;
  try {
    localStorage.setItem(CLAVE_LETRA, t.clave);
  } catch {
  }
}

// src/ui/seguridad.ts
var K_PIN = "pinRegistro";
var K_FALLOS = "pinFallos";
var K_ULTIMO = "pinUltimoFallo";
var leer = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
var escribir = (k, v) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
  }
};
function leerPin() {
  const t = leer(K_PIN);
  if (!t) return null;
  try {
    const r = JSON.parse(t);
    return typeof r.sal === "string" && typeof r.hash === "string" && typeof r.iter === "number" ? r : null;
  } catch {
    return null;
  }
}
var hayPin = () => leerPin() !== null;
var estado = { bloqueada: hayPin() };
var SEGUNDOS_PARA_BLOQUEAR = 60;
function campoPin(etiqueta) {
  return h("input", { type: "password", inputMode: "numeric", autocomplete: "off", maxLength: 6, "aria-label": etiqueta });
}
function pantallaBloqueo(alAbrir) {
  const pin = campoPin("PIN");
  const err = h("p", { role: "alert", className: "error" });
  const boton = h("button", { type: "submit", className: "primario" }, "Abrir");
  const intentar = async (e) => {
    e.preventDefault();
    const fallos = Number(leer(K_FALLOS) ?? 0);
    const espera = esperaTrasFallos(fallos) - (Date.now() - Number(leer(K_ULTIMO) ?? 0));
    if (espera > 0) return void (err.textContent = `Espera ${Math.ceil(espera / 1e3)} segundos antes de intentar de nuevo.`);
    const r = leerPin();
    if (r && await verificarPin(pin.value, r)) {
      escribir(K_FALLOS, null);
      escribir(K_ULTIMO, null);
      estado.bloqueada = false;
      return alAbrir();
    }
    escribir(K_FALLOS, String(fallos + 1));
    escribir(K_ULTIMO, String(Date.now()));
    pin.value = "";
    const sig = esperaTrasFallos(fallos + 1);
    err.textContent = sig > 0 ? `PIN incorrecto. Espera ${Math.ceil(sig / 1e3)} segundos.` : "PIN incorrecto.";
  };
  return h(
    "main",
    {},
    h("h1", {}, "Mis finanzas"),
    h("p", { className: "nota" }, "Escribe tu PIN para abrir."),
    h("form", { onsubmit: intentar }, campo("PIN", pin), err, boton),
    h(
      "details",
      {},
      h("summary", {}, "Olvid\xE9 mi PIN"),
      h("p", {}, "El PIN no se puede recuperar. La \xFAnica salida es borrar los datos de este tel\xE9fono y restaurar un respaldo (si lo tienes)."),
      h(
        "button",
        {
          type: "button",
          className: "peligro",
          onclick: async () => {
            if (!await confirmar("\xBFBorrar todo y quitar el PIN?", "Se eliminan todos los datos de este tel\xE9fono. Solo podr\xE1s recuperarlos con un respaldo.", "Borrar todo")) return;
            try {
              await borrarTodo();
              for (const k of [K_PIN, K_FALLOS, K_ULTIMO]) escribir(k, null);
              estado.bloqueada = false;
              app.datos = null;
              render();
            } catch (ex) {
              err.textContent = mensajeError(ex, "No se pudo borrar.");
            }
          }
        },
        "Borrar todo y quitar el PIN"
      )
    )
  );
}
function hojaCrearPin(alTerminar) {
  const a = campoPin("PIN nuevo");
  const b = campoPin("Repite el PIN");
  const err = h("p", { role: "alert", className: "error" });
  let hoja;
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        if (!pinValido(a.value)) return void (err.textContent = "El PIN debe tener de 4 a 6 n\xFAmeros.");
        if (a.value !== b.value) return void (err.textContent = "Los dos PIN no coinciden.");
        try {
          escribir(K_PIN, JSON.stringify(await crearPin(a.value)));
          escribir(K_FALLOS, null);
          hoja.cerrar();
          mostrarAviso("PIN activado. Se pedir\xE1 al abrir la app.", null);
          alTerminar();
        } catch (ex) {
          err.textContent = mensajeError(ex);
        }
      }
    },
    campo("PIN nuevo (4 a 6 n\xFAmeros)", a),
    campo("Repite el PIN", b),
    h("p", { className: "nota" }, "El PIN evita que otra persona abra la app en tu tel\xE9fono. No cifra los datos guardados: usa tambi\xE9n el bloqueo del tel\xE9fono."),
    err,
    h("button", { type: "submit", className: "primario" }, "Activar PIN")
  );
  hoja = abrirHoja("Crear PIN", form);
}
function hojaQuitarPin(alTerminar) {
  const a = campoPin("PIN actual");
  const err = h("p", { role: "alert", className: "error" });
  let hoja;
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const r = leerPin();
        if (!r || !await verificarPin(a.value, r)) return void (err.textContent = "PIN incorrecto.");
        escribir(K_PIN, null);
        escribir(K_FALLOS, null);
        hoja.cerrar();
        mostrarAviso("PIN quitado.", null);
        alTerminar();
      }
    },
    campo("PIN actual", a),
    err,
    h("button", { type: "submit", className: "primario" }, "Quitar PIN")
  );
  hoja = abrirHoja("Quitar PIN", form);
}
function hojaClave(o) {
  const a = h("input", { type: "password", autocomplete: "off", "aria-label": "Contrase\xF1a" });
  const b = h("input", { type: "password", autocomplete: "off", "aria-label": "Repite la contrase\xF1a" });
  const err = h("p", { role: "alert", className: "error" });
  let hoja;
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        if (o.confirmar) {
          if (a.value.length < 8) return void (err.textContent = "La contrase\xF1a debe tener al menos 8 caracteres.");
          if (a.value !== b.value) return void (err.textContent = "Las dos contrase\xF1as no coinciden.");
        }
        const r = await o.alAceptar(a.value);
        if (r) err.textContent = r;
        else hoja.cerrar();
      }
    },
    campo("Contrase\xF1a", a),
    o.confirmar ? campo("Repite la contrase\xF1a", b) : null,
    o.confirmar ? h("p", { className: "nota" }, "Si la olvidas, nadie podr\xE1 abrir este respaldo. An\xF3tala en un lugar seguro.") : null,
    err,
    h("button", { type: "submit", className: "primario" }, o.boton)
  );
  hoja = abrirHoja(o.titulo, form);
}

// src/ui/ajustes.ts
var MAX_BYTES = 5 * 1024 * 1024;
var esInstalada = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
function descargar(nombre, contenido, tipo) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = h("a", { href: url, download: nombre });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
}
function revisarRespaldo(texto2, zona, err, alCancelar) {
  err.textContent = "";
  zona.replaceChildren();
  if (esSobreCifrado(texto2)) {
    zona.append(
      h(
        "div",
        { className: "tarjeta" },
        h("p", {}, "Este respaldo est\xE1 cifrado. Escribe la contrase\xF1a con la que lo guardaste."),
        h("button", {
          type: "button",
          className: "primario",
          onclick: () => hojaClave({
            titulo: "Contrase\xF1a del respaldo",
            boton: "Descifrar",
            confirmar: false,
            alAceptar: async (clave) => {
              try {
                revisarRespaldo(await descifrarTexto(texto2, clave), zona, err, alCancelar);
              } catch (ex) {
                return mensajeError(ex);
              }
            }
          })
        }, "Escribir contrase\xF1a"),
        h("button", { type: "button", onclick: () => (zona.replaceChildren(), alCancelar()) }, "Cancelar")
      )
    );
    return;
  }
  if (texto2.length > MAX_BYTES) return void (err.textContent = "El texto es demasiado grande para ser un respaldo.");
  const r = leerRespaldo(texto2);
  if (!r.ok) return void (err.textContent = `No se restaur\xF3 nada. ${r.error}`);
  const n = r.datos;
  zona.append(
    h(
      "div",
      { className: "tarjeta" },
      h("p", {}, `Este respaldo tiene ${n.movimientos.length} movimientos y ${n.pendientes.length} pagos. Dinero calculado: ${formatearMonto(calcularSaldo(n))}.`),
      h("p", {}, app.datos ? "Restaurarlo reemplaza todo lo que tienes ahora. Podr\xE1s deshacerlo durante unos segundos." : "Se cargar\xE1n estos datos en este tel\xE9fono."),
      h(
        "button",
        {
          type: "button",
          className: "primario",
          onclick: async () => {
            if (await aplicar(n, "Respaldo restaurado.")) ir({ t: "hoy" });
          }
        },
        app.datos ? "Reemplazar mis datos" : "Cargar respaldo"
      ),
      h("button", { type: "button", onclick: () => (zona.replaceChildren(), alCancelar()) }, "Cancelar")
    )
  );
}
function bloqueRestaurar(err) {
  const zona = h("div", {});
  const archivo = h("input", { type: "file", accept: "application/json,.json,text/plain" });
  archivo.addEventListener("change", async () => {
    const f = archivo.files?.[0];
    if (!f) return;
    if (f.size > MAX_BYTES) return void (err.textContent = "El archivo es demasiado grande para ser un respaldo.");
    revisarRespaldo(await f.text(), zona, err, () => archivo.value = "");
  });
  const caja = h("textarea", { rows: 4, placeholder: "Pega aqu\xED el texto del respaldo", "aria-label": "Texto del respaldo", style: "width:100%;font:inherit;padding:8px;border-radius:10px" });
  return h(
    "div",
    {},
    campo("Elige un archivo de respaldo", archivo),
    h(
      "details",
      {},
      h("summary", {}, "O pega el texto del respaldo"),
      caja,
      h("button", { type: "button", onclick: () => revisarRespaldo(caja.value.trim(), zona, err, () => caja.value = "") }, "Revisar texto")
    ),
    zona
  );
}
function pantallaAjustes(d) {
  const msg = h("p", { role: "status", className: "nota" });
  const err = h("p", { role: "alert", className: "error" });
  const restaurar = bloqueRestaurar(err);
  const hoy = fechaLocal();
  const marcarRespaldo = async () => {
    const nuevo = { ...d, config: { ...d.config, ultimoRespaldo: hoy } };
    await aplicar(nuevo);
    return nuevo;
  };
  const contenido = (datos) => serializarRespaldo(datos, (/* @__PURE__ */ new Date()).toISOString());
  const guardarConHoja = async (clave) => {
    err.textContent = "";
    const datos = { ...d, config: { ...d.config, ultimoRespaldo: hoy } };
    const texto2 = clave ? await cifrarTexto(contenido(datos), clave) : contenido(datos);
    const archivo = new File([texto2], `finanzas-respaldo${clave ? "-cifrado" : ""}-${hoy}.json`, { type: "application/json" });
    try {
      if (navigator.canShare?.({ files: [archivo] })) {
        await navigator.share({ files: [archivo], title: "Respaldo de Mis finanzas" });
      } else if (!esInstalada()) {
        descargar(archivo.name, texto2, "application/json");
      } else {
        return void (err.textContent = 'Este tel\xE9fono no permite compartir archivos desde aqu\xED. Usa "Copiar como texto".');
      }
    } catch (ex) {
      if (ex instanceof DOMException && ex.name === "AbortError") return;
      return void (err.textContent = 'No se pudo guardar el archivo. Prueba con "Copiar como texto".');
    }
    await marcarRespaldo();
    msg.textContent = clave ? "Respaldo cifrado listo. Sin la contrase\xF1a no se puede abrir: no la pierdas." : "Respaldo listo. Gu\xE1rdalo en un lugar privado: el archivo no est\xE1 cifrado.";
  };
  const copiarTexto = async () => {
    err.textContent = "";
    try {
      await navigator.clipboard.writeText(contenido({ ...d, config: { ...d.config, ultimoRespaldo: hoy } }));
      await marcarRespaldo();
      msg.textContent = "Copiado. P\xE9galo en Notas o env\xEDatelo por correo o WhatsApp. No est\xE1 cifrado: gu\xE1rdalo en un lugar privado.";
    } catch {
      err.textContent = 'No se pudo copiar. Prueba con "Guardar respaldo".';
    }
  };
  const actual = tamanoDeLetra(leerTamanoLetra()).clave;
  const botonesLetra = h(
    "div",
    { className: "segmentos", role: "group", "aria-label": "Tama\xF1o de letra" },
    ...TAMANOS_LETRA.map(
      (t) => h(
        "button",
        {
          type: "button",
          className: t.clave === actual ? "activo" : "",
          "aria-pressed": String(t.clave === actual),
          onclick: () => (aplicarTamanoLetra(t.clave, true), render())
        },
        t.texto
      )
    )
  );
  const palabra = h("input", { type: "text", autocomplete: "off", autocapitalize: "characters" });
  const errBorrar = h("p", { role: "alert", className: "error" });
  const ultimo = d.config.ultimoRespaldo;
  return h(
    "main",
    {},
    encabezado("Respaldo y ajustes", { t: "mas" }),
    h(
      "p",
      { className: "alerta", role: "note" },
      "Tus datos viven solo en este tel\xE9fono y no est\xE1n cifrados. Si se borran los datos del navegador, o cambias de tel\xE9fono, puedes perder todo. Guarda un respaldo seguido en un lugar privado."
    ),
    h("h2", {}, "Respaldo"),
    h("p", { className: "nota" }, ultimo ? `\xDAltimo respaldo: ${fechaLarga(ultimo)}.` : "Todav\xEDa no has hecho ning\xFAn respaldo."),
    h("button", {
      type: "button",
      className: "primario",
      onclick: () => hojaClave({
        titulo: "Respaldo cifrado",
        boton: "Cifrar y guardar",
        confirmar: true,
        alAceptar: async (clave) => {
          try {
            await guardarConHoja(clave);
          } catch (ex) {
            return mensajeError(ex);
          }
        }
      })
    }, "Guardar respaldo cifrado (recomendado)"),
    h("button", { type: "button", onclick: () => void guardarConHoja() }, "Guardar respaldo sin cifrar"),
    h("button", { type: "button", onclick: () => void copiarTexto() }, "Copiar como texto (sin cifrar)"),
    h("p", { className: "nota" }, '"Guardar respaldo" abre las opciones del tel\xE9fono (Archivos, iCloud, correo\u2026). "Copiar como texto" sirve si lo anterior falla: p\xE9galo en Notas.'),
    h("h2", {}, "Restaurar"),
    restaurar,
    h("h2", {}, "Seguridad"),
    h("p", { className: "nota" }, hayPin() ? "El PIN est\xE1 activo: se pide al abrir la app y al volver tras un minuto fuera." : "Pon un PIN para que nadie m\xE1s abra la app en tu tel\xE9fono. No cifra los datos guardados."),
    hayPin() ? h("div", { className: "botones" }, h("button", { type: "button", onclick: () => hojaCrearPin(render) }, "Cambiar PIN"), h("button", { type: "button", onclick: () => hojaQuitarPin(render) }, "Quitar PIN")) : h("button", { type: "button", className: "primario", onclick: () => hojaCrearPin(render) }, "Activar PIN"),
    h("h2", {}, "Pareja"),
    h("p", { className: "nota" }, "Si compartes gastos con tu pareja, puedes marcar cada gasto como personal o de pareja y ver los totales por separado. Todo se queda en este tel\xE9fono: cada persona usa su propia app."),
    h(
      "label",
      { className: "radio" },
      h("input", { type: "checkbox", checked: !!d.config.usarPareja, onchange: (e) => void aplicar({ ...d, config: { ...d.config, usarPareja: e.target.checked } }, "Listo.").then(() => render()) }),
      "Llevar tambi\xE9n gastos de pareja"
    ),
    h("h2", {}, "Letra"),
    h("p", { className: "nota" }, "Tama\xF1o del texto en toda la app."),
    botonesLetra,
    h("h2", {}, "Exportar"),
    h(
      "button",
      {
        type: "button",
        onclick: async () => {
          const csv = exportarCSV(d);
          const archivo = new File([csv], `finanzas-${hoy}.csv`, { type: "text/csv" });
          try {
            if (navigator.canShare?.({ files: [archivo] })) await navigator.share({ files: [archivo], title: "Mis finanzas (CSV)" });
            else if (!esInstalada()) descargar(archivo.name, csv, "text/csv;charset=utf-8");
            else return void (err.textContent = "Este tel\xE9fono no permite compartir archivos desde aqu\xED.");
            msg.textContent = "Exportaci\xF3n lista (CSV, sin cifrar).";
          } catch (ex) {
            if (!(ex instanceof DOMException && ex.name === "AbortError")) err.textContent = "No se pudo exportar.";
          }
        }
      },
      "Exportar a CSV"
    ),
    msg,
    err,
    h("h2", {}, "Borrar todo"),
    h("p", {}, "Esto elimina todos tus datos de este tel\xE9fono y no se puede deshacer. Haz un respaldo antes."),
    campo("Para confirmar, escribe BORRAR", palabra),
    errBorrar,
    h(
      "button",
      {
        type: "button",
        className: "peligro",
        onclick: async () => {
          if (palabra.value.trim().toUpperCase() !== "BORRAR") return void (errBorrar.textContent = "Escribe la palabra BORRAR para confirmar.");
          try {
            await borrarTodo();
            app.datos = null;
            app.aviso = null;
            app.vista = { t: "hoy" };
            render();
          } catch (ex) {
            errBorrar.textContent = mensajeError(ex, "No se pudo borrar.");
          }
        }
      },
      "Borrar todos mis datos"
    )
  );
}

// src/ui/fotos.ts
var LADO_MAX = 480;
async function reducirFoto(archivo) {
  if (!archivo.type.startsWith("image/")) throw new Error("Elige un archivo de imagen.");
  const bmp = await createImageBitmap(archivo);
  let lado = LADO_MAX;
  for (let intento = 0; intento < 4; intento++, lado = Math.round(lado * 0.75)) {
    const [w, a] = tamanoReducido(bmp.width, bmp.height, lado);
    const lienzo = document.createElement("canvas");
    lienzo.width = w;
    lienzo.height = a;
    const ctx = lienzo.getContext("2d");
    if (!ctx) break;
    ctx.drawImage(bmp, 0, 0, w, a);
    const url = lienzo.toDataURL("image/jpeg", 0.72);
    if (url.length <= MAX_IMAGEN) return url;
  }
  throw new Error("No se pudo reducir esa foto. Prueba con otra.");
}
function campoFoto(etiqueta, inicial) {
  let actual = inicial;
  const msg = h("p", { role: "alert", className: "error" });
  const caja = h("div", { className: "campo" });
  const archivo = h("input", { type: "file", accept: "image/*", hidden: true, "aria-label": etiqueta });
  archivo.addEventListener("change", async () => {
    const f = archivo.files?.[0];
    archivo.value = "";
    if (!f) return;
    msg.textContent = "";
    try {
      actual = await reducirFoto(f);
      pintar3();
    } catch (ex) {
      msg.textContent = ex instanceof Error ? ex.message : "No se pudo usar esa foto.";
    }
  });
  const pintar3 = () => caja.replaceChildren(
    h("p", { className: "etiqueta" }, etiqueta),
    ...actual ? [h("img", { className: "foto-previa", src: actual, alt: "Foto elegida" })] : [],
    h(
      "div",
      { className: "botones" },
      h("button", { type: "button", onclick: () => archivo.click() }, actual ? "Cambiar foto" : "Elegir foto"),
      ...actual ? [h("button", { type: "button", onclick: () => (actual = void 0, pintar3()) }, "Quitar foto")] : []
    ),
    h("p", { className: "nota" }, "La foto se queda en este tel\xE9fono. Se reduce para que ocupe poco."),
    msg,
    archivo
  );
  pintar3();
  return { el: caja, valor: () => actual };
}

// src/ui/bancos.ts
var BANCOS = ["Banreservas", "Popular", "BHD", "Scotiabank", "Promerica", "APAP", "Asociaci\xF3n Cibao", "Banco Caribe", "Santa Cruz", "Vimenca", "Lafise"];
var OTRO = "__otro__";
function selectorBanco(etiqueta, inicial, alCambiar) {
  const conocido = inicial !== void 0 && BANCOS.includes(inicial);
  const otroTexto = h("input", { type: "text", autocomplete: "off", placeholder: "Nombre del banco", value: inicial && !conocido ? inicial : "" });
  const campoOtro = h("div", {}, campo("\xBFCu\xE1l banco?", otroTexto));
  campoOtro.hidden = !(inicial && !conocido);
  const baldosas = baldosasElegir(
    [...BANCOS.map((b) => ({ clave: b, texto: b })), { clave: OTRO, texto: "Otro banco" }],
    inicial === void 0 ? void 0 : conocido ? inicial : OTRO,
    (c) => {
      campoOtro.hidden = c !== OTRO;
      alCambiar?.(valor());
    },
    etiqueta
  );
  otroTexto.addEventListener("input", () => alCambiar?.(valor()));
  const valor = () => {
    const v = baldosas.valor();
    if (v === void 0) return void 0;
    return v === OTRO ? otroTexto.value.trim() || void 0 : v;
  };
  return { el: h("div", {}, h("p", { className: "etiqueta" }, etiqueta), baldosas.el, campoOtro), valor };
}

// src/ui/formapago.ts
function abrirAsistenteFormaPago(o) {
  const contenido = h("div", {});
  const hoja = abrirHoja("Agregar forma de pago", contenido);
  let tipo = "ahorros";
  let banco;
  const pintar3 = (...hijos) => contenido.replaceChildren(...hijos.filter((x) => !!x));
  function paso1() {
    const formas = FORMAS_DE_PAGO.filter((f) => !(o.soloCuentas && f.clave === "tarjeta"));
    pintar3(
      h("p", { className: "nota" }, "\xBFQu\xE9 quieres agregar?"),
      h(
        "div",
        { className: "baldosas" },
        ...formas.map(
          (f) => h(
            "button",
            { type: "button", className: "baldosa", onclick: () => (tipo = f.clave, banco = void 0, pideBanco(tipo) ? paso2() : paso3()) },
            f.texto,
            h("small", {}, f.descripcion)
          )
        )
      )
    );
  }
  function paso2() {
    const sel = selectorBanco("\xBFDe cu\xE1l banco?", banco);
    pintar3(
      sel.el,
      h("button", { type: "button", className: "primario", onclick: () => (banco = sel.valor(), paso3()) }, "Siguiente"),
      h("button", { type: "button", className: "secundario", onclick: () => (banco = void 0, paso3()) }, "Prefiero ponerle mi propio nombre"),
      h("button", { type: "button", onclick: paso1 }, "Atr\xE1s")
    );
  }
  function paso3() {
    const err = h("p", { role: "alert", className: "error" });
    const nombre = h("input", { type: "text", autocomplete: "off", value: nombreSugerido(tipo, banco) });
    const saldo = campoMonto();
    const incluir = h("input", { type: "checkbox", checked: tipo !== "inversiones" });
    const corte = h("input", { type: "text", inputMode: "numeric" });
    const pago = h("input", { type: "text", inputMode: "numeric" });
    const dia = (t) => t.trim() === "" ? void 0 : Number(t.trim());
    const guardar2 = async () => {
      const d = app.datos;
      try {
        let nuevo;
        let forma;
        const id = nuevoId();
        if (tipo === "tarjeta") {
          nuevo = agregarCredito(d, { id, nombre: nombre.value, tipo: "tarjeta", diaCorte: dia(corte.value), diaPago: dia(pago.value) });
          forma = { tipo: "tarjeta", referencia: id };
        } else {
          const t = saldo.value.trim();
          const m = t === "" || /^0+(\.0*)?$/.test(t) ? 0 : parsearMonto(t);
          if (m === null) return void (err.textContent = "Escribe cu\xE1nto tienes ahora, por ejemplo 5,000.");
          nuevo = agregarCuenta(d, {
            id,
            nombre: nombre.value,
            tipo: tipo === "efectivo" ? "efectivo" : "banco",
            subtipo: tipo === "efectivo" ? void 0 : tipo,
            banco,
            incluirEnLibre: incluir.checked,
            saldoInicialCentavos: m
          });
          forma = { tipo: "cuenta", cuentaId: id };
        }
        if (await aplicar(nuevo)) {
          hoja.cerrar();
          o.alTerminar(forma);
        }
      } catch (ex) {
        err.textContent = mensajeError(ex);
      }
    };
    pintar3(
      h(
        "form",
        { onsubmit: (e) => (e.preventDefault(), void guardar2()) },
        campo("Nombre", nombre, "Ponle el nombre que quieras."),
        tipo === "tarjeta" ? h("div", {}, campo("D\xEDa de corte (1 a 31, opcional)", corte), campo("D\xEDa l\xEDmite de pago (1 a 31, opcional)", pago)) : h("div", {}, campo("\xBFCu\xE1nto tienes ahora?", conSigno(saldo), "Puedes dejarlo en 0."), h("label", { className: "radio" }, incluir, "Contar este dinero en mi libre")),
        err,
        h("button", { type: "submit", className: "primario" }, "Guardar"),
        h("button", { type: "button", onclick: () => pideBanco(tipo) ? paso2() : paso1() }, "Atr\xE1s")
      )
    );
    nombre.focus();
  }
  paso1();
}

// src/ui/graficas.ts
var NS = "http://www.w3.org/2000/svg";
var COLORES = ["var(--g1)", "var(--g2)", "var(--g3)", "var(--g4)", "var(--g5)", "var(--g6)"];
function dona(porciones, titulo) {
  const total = porciones.reduce((s, p) => s + p.valor, 0);
  const resumen2 = `${titulo}. ${porciones.map((p) => `${p.etiqueta}: ${formatearMonto(p.valor)}, ${p.porcentaje} por ciento`).join(". ")}.`;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 42 42");
  svg.setAttribute("class", "dona");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", resumen2);
  const R = 15.915494309189533;
  const circulo = (color, dash, offset) => {
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("cx", "21");
    c.setAttribute("cy", "21");
    c.setAttribute("r", String(R));
    c.setAttribute("fill", "none");
    c.setAttribute("stroke", color);
    c.setAttribute("stroke-width", "6");
    c.setAttribute("stroke-dasharray", `${dash} ${100 - dash}`);
    c.setAttribute("stroke-dashoffset", String(offset));
    return c;
  };
  svg.append(circulo("var(--fondo)", 100, 0));
  let acumulado = 0;
  porciones.forEach((p, i) => {
    const pct = total > 0 ? p.valor / total * 100 : 0;
    const hueco = porciones.length > 1 ? Math.min(0.6, pct / 3) : 0;
    svg.append(circulo(COLORES[i % COLORES.length], Math.max(pct - hueco, 0), 25 - acumulado));
    acumulado += pct;
  });
  const leyenda = h(
    "ul",
    { className: "leyenda" },
    ...porciones.map(
      (p, i) => h(
        "li",
        {},
        h("span", { className: "muestra", "aria-hidden": "true", style: `background:${COLORES[i % COLORES.length]}` }),
        h("span", { className: "etq" }, p.etiqueta, p.nota && h("small", {}, p.nota)),
        h("span", { className: "val" }, `${formatearMonto(p.valor)} \xB7 ${p.porcentaje} %`)
      )
    )
  );
  return h("div", { className: "grafica" }, svg, leyenda);
}
function barras(filas) {
  const mayor = Math.max(1, ...filas.map((f) => f.valor));
  return h(
    "ul",
    { className: "barras" },
    ...filas.map(
      (f) => h(
        "li",
        {},
        h("div", { className: "barras-cab" }, h("strong", {}, f.etiqueta), h("span", {}, formatearMonto(f.valor))),
        h("div", { className: "barra", "aria-hidden": "true" }, h("div", { className: f.estado ? `estado-${f.estado}` : "", style: `width:${Math.max(3, Math.round(f.valor / mayor * 100))}%` })),
        f.detalle ? h("span", { className: `estado-texto${f.estado ? ` estado-${f.estado}` : ""}` }, f.detalle) : null
      )
    )
  );
}

// src/ui/cuentas.ts
function pantallaCuentas(d) {
  const saldos = calcularSaldosPorCuenta(d);
  const tarjetas = d.creditos.filter((c) => c.tipo === "tarjeta");
  return h(
    "main",
    {},
    encabezado("Cuentas"),
    h("div", { className: "tarjeta" }, h("p", { className: "etiqueta" }, "DINERO TOTAL"), h("p", { className: "total-cuentas" }, formatearMonto(calcularSaldo(d))), calcularSaldoLibre(d) !== calcularSaldo(d) ? h("p", { className: "nota" }, `Cuenta para tu libre: ${formatearMonto(calcularSaldoLibre(d))}`) : null),
    distribucionDinero(d).length ? h(
      "div",
      {},
      h("h2", {}, "D\xF3nde est\xE1 tu dinero"),
      dona(distribucionDinero(d).map((x) => ({ etiqueta: x.nombre, valor: x.valor, porcentaje: x.porcentaje, nota: x.cuentaParaLibre ? void 0 : "fuera de tu libre" })), "D\xF3nde est\xE1 tu dinero"),
      h("h2", {}, "Por tipo de cuenta"),
      barras(distribucionPorTipo(d).map((x) => ({ etiqueta: x.nombre, valor: x.valor, detalle: `${x.porcentaje} % de tu dinero${x.cuentaParaLibre ? "" : " \xB7 fuera de tu libre"}` }))),
      h("h2", {}, "Tus cuentas")
    ) : null,
    h(
      "ul",
      { className: "lista" },
      ...d.cuentas.map(
        (c) => h(
          "li",
          {},
          ...c.imagen ? [h("img", { className: "miniatura", src: c.imagen, alt: "" })] : [],
          h("div", { className: "fila" }, h("strong", {}, c.nombre), h("span", {}, `${etiquetaCuenta(c)}${c.tipo !== "efectivo" && c.banco && c.banco !== c.nombre ? ` \xB7 ${c.banco}` : ""}${cuentaCuentaParaLibre(c) ? "" : " \xB7 no cuenta en tu libre"}`)),
          h("span", { className: "monto-item" }, formatearMonto(saldos.get(c.id) ?? 0)),
          h("button", { type: "button", "aria-label": `Editar ${c.nombre}`, onclick: () => ir({ t: "cuenta", editarId: c.id }) }, "Editar")
        )
      )
    ),
    h("div", { className: "fila-chips" }, h("button", { type: "button", onclick: () => ir({ t: "transferir" }) }, "Transferir"), h("button", { type: "button", onclick: () => ir({ t: "dia" }) }, "Ponerme al d\xEDa")),
    h("button", { type: "button", className: "primario", onclick: () => abrirAsistenteFormaPago({ alTerminar: () => ir({ t: "cuentas" }) }) }, "+ Agregar forma de pago"),
    tarjetas.length ? h("h2", {}, "Tarjetas de cr\xE9dito") : null,
    tarjetas.length ? h(
      "ul",
      { className: "lista" },
      ...tarjetas.map(
        (t) => h(
          "li",
          {},
          h("div", { className: "fila" }, h("strong", {}, t.nombre), h("span", {}, `Por pagar: ${formatearMonto(calcularPorPagarDe(d.movimientos, "tarjeta", t.id))}`)),
          h("button", { type: "button", "aria-label": `Ver ${t.nombre} en Pagos`, onclick: () => ir({ t: "pagos" }) }, "En Pagos")
        )
      )
    ) : null
  );
}
function formularioCuenta(o) {
  const { d, editar } = o;
  const err = h("p", { role: "alert", className: "error" });
  let tipo = editar?.tipo ?? o.inicial?.tipo ?? "banco";
  const banco = selectorBanco("\xBFDe cu\xE1l banco?", editar?.banco ?? o.inicial?.banco);
  const nombre = h("input", { type: "text", autocomplete: "off", value: editar?.nombre ?? (tipo === "efectivo" ? "Efectivo" : o.inicial?.banco ?? "") });
  const saldo = campoMonto(editar ? "" : "");
  const incluir = h("input", { type: "checkbox", checked: editar ? cuentaCuentaParaLibre(editar) : true });
  const pareja = h("input", { type: "checkbox", checked: editar?.ambito === "pareja" });
  const zonaBanco = h("div", {});
  const foto = campoFoto("Foto de la cuenta (opcional)", editar?.imagen);
  const tipoBaldosas = baldosasElegir(
    [{ clave: "efectivo", texto: "Efectivo" }, { clave: "banco", texto: "Cuenta de banco" }],
    tipo,
    (c) => {
      tipo = c;
      if (tipo === "efectivo" && !nombre.value.trim()) nombre.value = "Efectivo";
      pintarBanco();
    },
    "Tipo de cuenta"
  );
  const pintarBanco = () => zonaBanco.replaceChildren(...tipo === "banco" ? [banco.el] : []);
  pintarBanco();
  banco.el.addEventListener("click", () => {
    const b = banco.valor();
    if (b && !nombre.value.trim()) nombre.value = b;
  });
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          const b = tipo === "banco" ? banco.valor() : void 0;
          let nuevo;
          const id = editar?.id ?? nuevoId();
          if (editar) {
            nuevo = editarCuenta(d, editar.id, { nombre: nombre.value, banco: b, incluirEnLibre: incluir.checked, ...d.config.usarPareja ? { ambito: pareja.checked ? "pareja" : "personal" } : {} });
          } else {
            const t = saldo.value.trim();
            const m = t === "" || /^0+(\.0*)?$/.test(t) ? 0 : parsearMonto(t);
            if (m === null) return void (err.textContent = "Escribe cu\xE1nto tienes ahora en esta cuenta, por ejemplo 5,000.");
            nuevo = agregarCuenta(d, { id, nombre: nombre.value, tipo, banco: b, saldoInicialCentavos: m, incluirEnLibre: incluir.checked, ...d.config.usarPareja ? { ambito: pareja.checked ? "pareja" : "personal" } : {} });
          }
          if (foto.valor() !== editar?.imagen) nuevo = editarCuenta(nuevo, id, { imagen: foto.valor() });
          if (await aplicar(nuevo)) o.alTerminar();
        } catch (ex) {
          err.textContent = mensajeError(ex);
        }
      }
    },
    editar ? null : tipoBaldosas.el,
    zonaBanco,
    campo("Nombre de la cuenta", nombre, "Por ejemplo: Popular corriente."),
    editar ? h("p", { className: "nota" }, 'Para corregir cu\xE1nto dinero hay en la cuenta, usa "Ponerme al d\xEDa".') : campo("\xBFCu\xE1nto tienes ahora en esta cuenta?", conSigno(saldo), "Puedes dejarlo en 0."),
    foto.el,
    h("label", { className: "radio" }, incluir, "Contar este dinero en mi libre"),
    d.config.usarPareja ? h("label", { className: "radio" }, pareja, "Es una cuenta de pareja") : null,
    h("p", { className: "nota" }, "Quita la marca si es dinero que no piensas gastar, como unas inversiones."),
    err,
    h("button", { type: "submit", className: "primario" }, "Guardar"),
    h("button", { type: "button", onclick: o.alCancelar }, "Cancelar"),
    editar && h(
      "button",
      {
        type: "button",
        className: "peligro",
        onclick: async () => {
          if (!await confirmar("\xBFBorrar esta cuenta?", "Solo se puede borrar si no tiene movimientos.", "Borrar cuenta")) return;
          try {
            if (await aplicar(borrarCuenta(d, editar.id), "Cuenta borrada.")) o.alTerminar();
          } catch (ex) {
            err.textContent = mensajeError(ex);
          }
        }
      },
      "Borrar cuenta"
    )
  );
  void pesosATexto;
  return form;
}
function pantallaCuenta(d, editarId) {
  const editar = editarId ? d.cuentas.find((c) => c.id === editarId) : void 0;
  if (editarId && !editar) return pantallaCuentas(d);
  const volver2 = () => ir({ t: "cuentas" });
  return h("main", {}, encabezado(editar ? "Editar cuenta" : "Agregar cuenta", { t: "cuentas" }), formularioCuenta({ d, editar, alTerminar: volver2, alCancelar: volver2 }));
}

// src/ui/deuda.ts
var TIPOS_DEUDA = [
  { clave: "tarjeta", texto: "Tarjeta de cr\xE9dito" },
  { clave: "prestamo", texto: "Pr\xE9stamo de banco" },
  { clave: "otra", texto: "Otra deuda" }
];
var REPETICIONES = [
  { valor: "mensual", texto: "Cada mes" },
  { valor: "quincenal", texto: "Cada 15 d\xEDas" },
  { valor: "semanal", texto: "Cada semana" },
  { valor: "", texto: "No se repite" }
];
function tipoDeudaTexto(t) {
  return TIPOS_DEUDA.find((x) => x.clave === t)?.texto ?? "Deuda";
}
function resumenDeuda(d, u) {
  const cuota = d.pendientes.find((p) => p.deudaId === u.id && !p.pagadoEn);
  return [
    `${tipoDeudaTexto(u.tipo)}${u.banco ? ` \xB7 ${u.banco}` : ""}`,
    `Debes ${formatearMonto(u.saldoCentavos)} (anotado el ${fechaLarga(u.saldoActualizadoEn)})`,
    cuota ? `Cuota ${formatearMonto(cuota.montoCentavos)} \xB7 pr\xF3ximo pago ${fechaLarga(cuota.vence)}` : "Sin cuota registrada"
  ];
}
function formularioDeuda(o) {
  const { d, editar } = o;
  const hoy = fechaLocal();
  const cuotaActual = editar ? d.pendientes.find((p) => p.deudaId === editar.id && !p.pagadoEn) : void 0;
  let tipo = editar?.tipo ?? o.tipoInicial ?? "tarjeta";
  const err = h("p", { role: "alert", className: "error" });
  const nombre = h("input", { type: "text", autocomplete: "off", value: editar?.nombre ?? "" });
  const acreedor = h("input", { type: "text", autocomplete: "off", value: editar?.banco ?? "", placeholder: "Por ejemplo: tienda, familiar" });
  const banco = selectorBanco("\xBFDe cu\xE1l banco?", editar?.banco);
  const saldo = campoMonto(editar ? pesosATexto(editar.saldoCentavos) : "");
  const cuota = campoMonto(cuotaActual ? pesosATexto(cuotaActual.montoCentavos) : "");
  const proximo = h("input", { type: "date", value: cuotaActual?.vence ?? sumarDias(hoy, 14) });
  const repeticion = seleccion(REPETICIONES, cuotaActual ? cuotaActual.repeticion ?? "" : "mensual");
  const corte = h("input", { type: "text", inputMode: "numeric", value: editar?.creditoId ? String(d.creditos.find((c) => c.id === editar.creditoId)?.diaCorte ?? "") : "" });
  const zonaTipo = h("div", {});
  const pintarTipo = () => {
    zonaTipo.replaceChildren(
      ...tipo === "otra" ? [campo("\xBFA qui\xE9n le debes? (opcional)", acreedor)] : [banco.el]
    );
  };
  const tipos = baldosasElegir(TIPOS_DEUDA, tipo, (c) => (tipo = c, pintarTipo(), pintarCorte()), "Tipo de deuda");
  const zonaCorte = h("div", {});
  const pintarCorte = () => zonaCorte.replaceChildren(...tipo === "tarjeta" && !editar ? [campo("D\xEDa de corte (1 a 31, opcional)", corte, "Es cuando la tarjeta cierra sus compras. No es lo mismo que el d\xEDa de pago.")] : []);
  pintarTipo();
  pintarCorte();
  banco.el.addEventListener("click", () => {
    const b = banco.valor();
    if (b && !nombre.value.trim()) nombre.value = `${tipo === "tarjeta" ? "Tarjeta" : "Pr\xE9stamo"} ${b}`;
  });
  return h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const t = saldo.value.trim();
        const s = t === "" || /^0+(\.0*)?$/.test(t) ? 0 : parsearMonto(t);
        if (s === null) return void (err.textContent = "Escribe cu\xE1nto debes en total, por ejemplo 40,000.");
        const tc = cuota.value.trim();
        const c = tc === "" ? void 0 : parsearMonto(tc);
        if (c === null) return void (err.textContent = "La cuota no es v\xE1lida.");
        if (c !== void 0 && !proximo.value) return void (err.textContent = "Elige la fecha del pr\xF3ximo pago.");
        const rep = repeticion.value || void 0;
        const bancoTexto = tipo === "otra" ? acreedor.value.trim() || void 0 : banco.valor();
        const dc = corte.value.trim() === "" ? void 0 : Number(corte.value.trim());
        try {
          let nuevo;
          if (editar) {
            nuevo = editarDeuda(d, editar.id, {
              hoy,
              nombre: nombre.value,
              banco: bancoTexto,
              ...s !== editar.saldoCentavos ? { saldoCentavos: s } : {},
              cuotaCentavos: c === void 0 ? cuotaActual ? null : void 0 : c,
              ...c !== void 0 ? { proximoPago: proximo.value, repeticion: rep, idPendiente: nuevoId() } : {}
            });
          } else {
            nuevo = agregarDeuda(d, {
              id: nuevoId(),
              tipo,
              nombre: nombre.value,
              banco: bancoTexto,
              saldoCentavos: s,
              hoy,
              ...c !== void 0 ? { cuotaCentavos: c, proximoPago: proximo.value, repeticion: rep, idPendiente: nuevoId() } : {},
              ...tipo === "tarjeta" ? { diaCorte: dc, idCredito: nuevoId() } : {}
            });
          }
          if (await aplicar(nuevo)) o.alTerminar();
        } catch (ex) {
          err.textContent = mensajeError(ex);
        }
      }
    },
    editar ? h("p", { className: "nota" }, tipoDeudaTexto(editar.tipo)) : tipos.el,
    zonaTipo,
    campo("Nombre", nombre, "Por ejemplo: Visa Popular, Pr\xE9stamo del carro."),
    campo("\xBFCu\xE1nto debes en total?", conSigno(saldo), "Solo para que lo veas. No se resta de tu libre ni calcula intereses; actual\xEDzalo cuando recibas tu estado de cuenta."),
    h("h2", {}, "Tu pago"),
    campo("Cuota o pago que haces (opcional)", conSigno(cuota), "Si la pones, aparece en Pagos y se reserva en tu libre cuando se acerque la fecha."),
    campo("Fecha del pr\xF3ximo pago", proximo),
    campo("Se repite", repeticion),
    zonaCorte,
    err,
    h("button", { type: "submit", className: "primario" }, "Guardar"),
    h("button", { type: "button", onclick: o.alCancelar }, "Cancelar"),
    editar && h(
      "button",
      {
        type: "button",
        className: "peligro",
        onclick: async () => {
          if (!await confirmar("\xBFBorrar esta deuda?", "Se quitan tambi\xE9n sus cuotas sin pagar. Los pagos que ya hiciste se conservan.", "Borrar deuda")) return;
          try {
            if (await aplicar(borrarDeuda(d, editar.id), "Deuda borrada.")) o.alTerminar();
          } catch (ex) {
            err.textContent = mensajeError(ex);
          }
        }
      },
      "Borrar deuda"
    )
  );
}
function pantallaDeuda(d, editarId) {
  const editar = editarId ? d.deudas.find((u) => u.id === editarId) : void 0;
  const volver2 = () => ir({ t: "pagos" });
  if (editarId && !editar) return h("main", {}, encabezado("Deuda", { t: "pagos" }), h("p", {}, "No se encontr\xF3 esa deuda."));
  return h("main", {}, encabezado(editar ? "Editar deuda" : "Agregar deuda", { t: "pagos" }), formularioDeuda({ d, editar, alTerminar: volver2, alCancelar: volver2 }));
}

// src/ui/dia.ts
function pantallaDia(d) {
  const hoy = fechaLocal();
  const saldos = calcularSaldosPorCuenta(d);
  const err = h("p", { role: "alert", className: "error" });
  const zona = h("div", {});
  const entradas = d.cuentas.map((c) => {
    const monto = campoMonto();
    return { c, monto, campo: campo(`${c.nombre}: la app calcula ${formatearMonto(saldos.get(c.id) ?? 0)}`, conSigno(monto), "D\xE9jalo vac\xEDo si no quieres revisar esta cuenta.") };
  });
  const paso1 = h(
    "form",
    {
      onsubmit: (e) => {
        e.preventDefault();
        const reales = [];
        for (const { c, monto } of entradas) {
          const t = monto.value.trim();
          if (!t) continue;
          const real = /^0+(\.0*)?$/.test(t) ? 0 : parsearMonto(t);
          if (real === null) return void (err.textContent = `El monto de ${c.nombre} no es v\xE1lido.`);
          reales.push({ cuentaId: c.id, real, esperado: saldos.get(c.id) ?? 0 });
        }
        if (!reales.length) return void (err.textContent = "Escribe cu\xE1nto tienes realmente en al menos una cuenta.");
        err.textContent = "";
        paso2(reales);
      }
    },
    h("p", { className: "tarjeta" }, "Cuenta lo que tienes de verdad en cada cuenta (efectivo y banco) y la app anota la diferencia."),
    ...entradas.map((e) => e.campo),
    err,
    h("button", { type: "submit", className: "primario" }, "Continuar"),
    h("button", { type: "button", onclick: () => ir({ t: "hoy" }) }, "Cancelar")
  );
  function paso2(reales) {
    paso1.hidden = true;
    const nombre = (id) => d.cuentas.find((c) => c.id === id)?.nombre ?? "";
    const hayDif = reales.some((r) => r.real !== r.esperado);
    const err2 = h("p", { role: "alert", className: "error" });
    const confirmar2 = async () => {
      try {
        let nuevo = d;
        for (const r of reales) nuevo = ponerseAlDia(nuevo, { id: nuevoId(), saldoRealCentavos: r.real, fecha: hoy, cuentaId: r.cuentaId });
        if (await aplicar(nuevo, hayDif ? "Listo: las diferencias quedaron anotadas." : "Tu dinero ya cuadraba.")) ir({ t: "hoy" });
      } catch (ex) {
        err2.textContent = mensajeError(ex);
      }
    };
    poner(
      zona,
      h(
        "div",
        { className: "tarjeta" },
        ...reales.map((r) => {
          const dif = r.real - r.esperado;
          const texto2 = dif === 0 ? "cuadra" : dif < 0 ? `${formatearMonto(-dif)} menos de lo esperado \u2192 se guarda como "Sin clasificar"` : `${formatearMonto(dif)} m\xE1s de lo esperado \u2192 se guarda como "Ajuste" (no es ingreso)`;
          return h("p", {}, h("strong", {}, `${nombre(r.cuentaId)}: `), texto2);
        })
      ),
      hayDif ? h(
        "div",
        {},
        h("h2", {}, "\xBFFalt\xF3 registrar algo?"),
        h("p", {}, "Antes de confirmar: \xBFolvidaste anotar un ingreso o un pago?"),
        h(
          "div",
          { className: "bloque-botones" },
          h("button", { type: "button", onclick: () => ir({ t: "recibir" }) }, "S\xED, falta un ingreso"),
          h("button", { type: "button", onclick: () => ir({ t: "gasto" }) }, "S\xED, falta un gasto"),
          h("button", { type: "button", onclick: () => ir({ t: "pagos" }) }, "S\xED, falta marcar un pago")
        )
      ) : null,
      err2,
      h("button", { type: "button", className: "primario", onclick: () => void confirmar2() }, hayDif ? "No falt\xF3 nada, confirmar" : "Listo"),
      h("button", { type: "button", onclick: () => ir({ t: "hoy" }) }, "Cancelar")
    );
  }
  return h("main", {}, encabezado("Ponerme al d\xEDa", { t: "hoy" }), paso1, zona);
}

// src/ui/hoy.ts
var mostrarErrorHoy = (t) => mostrarAviso(t, null);
var mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
var SIGNO = { gasto: "\u2212", ingreso: "+", neutro: "" };
var TEXTO_EFECTO = { gasto: "Gasto", ingreso: "Ingreso", neutro: "" };
function filaItem(_d, i) {
  const abrir2 = () => i.origen === "movimiento" && i.tipo === "gasto" ? ir({ t: "gasto", editarId: i.id }) : ir({ t: "movimiento", id: i.id, origen: i.origen });
  return h(
    "li",
    {},
    h("div", { className: "fila" }, h("strong", {}, i.titulo), h("span", {}, `${i.detalle}${i.detalle ? " \xB7 " : ""}${fechaLarga(i.fecha)}`)),
    h("span", { className: "monto-item", "aria-label": `${TEXTO_EFECTO[i.efecto]} ${formatearMonto(i.montoCentavos)}` }, `${SIGNO[i.efecto]} ${formatearMonto(i.montoCentavos)}`),
    h("button", { type: "button", "aria-label": `Ver ${i.titulo}`, onclick: abrir2 }, i.origen === "movimiento" && i.tipo === "gasto" ? "Editar" : "Ver")
  );
}
function botonFlotante() {
  return h("button", { type: "button", className: "fab", onclick: () => ir({ t: "gasto" }) }, icono("suma"), "Gasto");
}
function pantallaHoy(d) {
  const hoy = fechaLocal();
  const r = calcularLibre(d, hoy);
  const partes = [];
  partes.push(h("p", { className: "etiqueta" }, `LIBRE HASTA EL ${fechaLarga(d.config.fechaLimite).toUpperCase()}`));
  partes.push(h("p", { className: "libre" + (r.libre < 0 ? " negativo" : "") }, formatearMonto(r.libre)));
  if (r.libre < 0) partes.push(h("p", { className: "faltan" }, `Te faltan ${formatearMonto(r.faltan)} para cubrir lo registrado.`));
  else if (r.guiaDiaria !== null) partes.push(h("p", { className: "guia" }, `Gu\xEDa por d\xEDa: ${formatearMonto(r.guiaDiaria)}`));
  partes.push(
    h(
      "div",
      { className: "dos-botones" },
      h("button", { type: "button", className: "primario", "aria-label": "Registrar un gasto", onclick: () => ir({ t: "gasto" }) }, "\u2212 Gasto"),
      h("button", { type: "button", className: "secundario fuerte", "aria-label": "Registrar un ingreso", onclick: () => ir({ t: "recibir" }) }, "+ Ingreso")
    )
  );
  const llevas = gastoDelPeriodo(d, hoy);
  if (llevas.semana > 0) partes.push(h("p", { className: "nota" }, `Hoy llevas ${formatearMonto(llevas.hoy)} \xB7 esta semana ${formatearMonto(llevas.semana)}`));
  const frecuentes = gastosFrecuentes(d);
  if (frecuentes.length) {
    partes.push(
      h("p", { className: "etiqueta" }, "REPETIR UNO RECIENTE"),
      h(
        "div",
        { className: "fila-chips" },
        ...frecuentes.map(
          (g) => h(
            "button",
            {
              type: "button",
              "aria-label": `Repetir ${g.categoria ?? "gasto"} de ${formatearMonto(g.montoCentavos)} con ${textoDePago(d, g.pago)}`,
              onclick: async () => {
                const forma = g.pago.tipo === "cuenta" ? { medio: "efectivo", cuentaId: g.pago.cuentaId } : { medio: g.pago.tipo, referencia: g.pago.referencia };
                try {
                  if (app.datos && await aplicar(agregarGasto(app.datos, { id: nuevoId(), montoCentavos: g.montoCentavos, fecha: hoy, categoria: g.categoria, ...forma }), "Gasto repetido y guardado.")) ir({ t: "hoy" });
                } catch (ex) {
                  mostrarErrorHoy(mensajeError(ex));
                }
              }
            },
            `${g.categoria ?? "Gasto"} \xB7 ${formatearMonto(g.montoCentavos)}`
          )
        )
      )
    );
  }
  const resp = necesitaRespaldo(d, hoy);
  if (resp) {
    partes.push(
      h(
        "div",
        { className: "tarjeta", role: "note" },
        h("p", {}, resp.texto),
        h("button", { type: "button", className: "secundario", onclick: () => ir({ t: "ajustes" }) }, "Respaldar ahora")
      )
    );
  }
  const rec = resp ? null : recordatorio(d, hoy);
  if (rec) {
    partes.push(
      h(
        "div",
        { className: "tarjeta", role: "note" },
        h("p", {}, rec.texto),
        rec.tipo === "atrasado" ? h("button", { type: "button", className: "secundario", onclick: () => ir({ t: "dia" }) }, "Ponerme al d\xEDa") : h("button", { type: "button", className: "secundario", onclick: async () => app.datos && await aplicar(marcarSinGasto(app.datos, hoy), "Listo: hoy no gastaste.") && ir({ t: "hoy" }) }, "Hoy no gast\xE9")
      )
    );
  }
  for (const m of metasPorRecordar(d, hoy).slice(0, 2)) {
    const p = progresoMeta(m);
    partes.push(
      h(
        "div",
        { className: "tarjeta meta", role: "note" },
        m.imagen ? h("img", { className: "foto-meta", src: m.imagen, alt: `Foto de la meta ${m.nombre}` }) : null,
        h("p", {}, h("strong", {}, m.nombre ?? "Tu meta")),
        m.frase ? h("p", { className: "frase" }, `\u201C${m.frase}\u201D`) : null,
        h("p", { className: "nota" }, `Llevas ${formatearMonto(m.ahorrado)} de ${formatearMonto(m.monto)} (${p.porcentaje} %).`),
        h(
          "div",
          { className: "botones" },
          h("button", { type: "button", className: "secundario", onclick: () => ir({ t: "metas" }) }, "Ver mi meta"),
          h("button", { type: "button", onclick: async () => app.datos && await aplicar(marcarRecordatorioVisto(app.datos, m.id, hoy)) && ir({ t: "hoy" }) }, "Listo")
        )
      )
    );
  }
  if (r.fechaVencida) partes.push(pedirFechaNueva(d, hoy));
  if (d.pendientes.every((p) => p.pagadoEn)) partes.push(h("p", { className: "nota" }, "A\xFAn no incluye pagos pendientes."));
  const lejanos = prestamosFueraDelPeriodo(d.pendientes, d.config.fechaLimite);
  if (lejanos.length) {
    partes.push(
      h("p", { className: "alerta", role: "note" }, `\u26A0 Aviso: ${lejanos.map((p) => p.nombre).join(", ")} se devuelve despu\xE9s de tu fecha l\xEDmite. Ese dinero cuenta como libre, pero tendr\xE1s que devolverlo.`)
    );
  }
  const proximo = d.pendientes.filter((p) => !p.pagadoEn).sort((a, b) => a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : 0)[0];
  if (proximo) partes.push(h("p", { className: "proximo" }, `Pr\xF3ximo pago: ${proximo.nombre}, ${formatearMonto(proximo.montoCentavos)}, ${fechaLarga(proximo.vence)}`));
  const fila = (txt, c, signo) => h("tr", {}, h("th", { scope: "row" }, `${signo} ${txt}`), h("td", {}, formatearMonto(c)));
  partes.push(
    h(
      "details",
      {},
      h("summary", {}, "Ver c\xF3mo se calcula"),
      h(
        "table",
        {},
        h(
          "tbody",
          {},
          fila("Dinero que cuenta para tu libre", r.saldo, ""),
          fila("Pagos pendientes", r.pendientes, "\u2212"),
          fila("Tarjeta por pagar", r.tarjetaPorPagar, "\u2212"),
          fila("Fiado por pagar", r.fiadoPorPagar, "\u2212"),
          fila("Apartados", r.apartados, "\u2212"),
          fila("Libre", r.libre, "=")
        )
      ),
      h("p", { className: "nota" }, r.dias !== null && r.guiaDiaria !== null ? `Gu\xEDa por d\xEDa = libre \xF7 ${r.dias} ${r.dias === 1 ? "d\xEDa" : "d\xEDas"}, redondeado hacia abajo.` : "Sin gu\xEDa por d\xEDa mientras el libre no sea positivo o la fecha no est\xE9 vigente.")
    )
  );
  const dist = distribucionDinero(d);
  const gastos = gastosPorCategoria(d, hoy.slice(0, 7));
  partes.push(
    h(
      "div",
      { className: "tarjeta" },
      h("p", { className: "etiqueta" }, "MI DINERO"),
      h("p", { className: "total-cuentas" }, formatearMonto(calcularSaldo(d))),
      r.saldoTotal !== r.saldo ? h("p", { className: "nota" }, `${formatearMonto(r.saldoTotal - r.saldo)} no cuenta para tu libre (inversiones u otras cuentas que apartaste).`) : null,
      h("h2", {}, "D\xF3nde est\xE1 tu dinero"),
      dist.length ? dona(dist.map((x) => ({ etiqueta: x.nombre, valor: x.valor, porcentaje: x.porcentaje, nota: x.cuentaParaLibre ? void 0 : "fuera de tu libre" })), "D\xF3nde est\xE1 tu dinero") : h("p", { className: "nota" }, "Todav\xEDa no hay dinero en tus cuentas."),
      h("h2", {}, "En qu\xE9 se va este mes"),
      d.config.usarPareja ? h("p", { className: "nota" }, (() => {
        const a = gastosPorAmbito(d, hoy.slice(0, 7));
        return `Personal ${formatearMonto(a.personal)} \xB7 De pareja ${formatearMonto(a.pareja)}`;
      })()) : null,
      gastos.items.length ? dona(gastos.items.map((x) => ({ etiqueta: x.categoria, valor: x.valor, porcentaje: x.porcentaje })), "En qu\xE9 se va este mes") : h("p", { className: "nota" }, "A\xFAn no hay gastos este mes."),
      h("button", { type: "button", className: "secundario", onclick: () => ir({ t: "cuentas" }) }, "Ver mis cuentas")
    )
  );
  const sinGastoHoy = d.diasSinGasto.includes(hoy);
  const gastoHoy = d.movimientos.some((m) => m.tipo === "gasto" && m.fecha === hoy);
  partes.push(
    h(
      "div",
      { className: "fila-chips" },
      h("button", { type: "button", onclick: () => ir({ t: "dia" }) }, "Ponerme al d\xEDa"),
      sinGastoHoy ? h("p", { className: "nota" }, "\u2713 Hoy marcado sin gastos.") : gastoHoy || rec ? null : h(
        "button",
        { type: "button", onclick: async () => app.datos && await aplicar(marcarSinGasto(app.datos, hoy), "Listo: hoy no gastaste.") && ir({ t: "hoy" }) },
        "Hoy no gast\xE9"
      )
    )
  );
  const items = movimientosDelMes(d, hoy.slice(0, 7)).dias.flatMap((x) => x.items).slice(0, 5);
  if (items.length) {
    partes.push(h("h2", {}, "\xDAltimos movimientos"), h("ul", { className: "lista" }, ...items.map((i) => filaItem(d, i))));
  }
  partes.push(h("button", { type: "button", className: "secundario", onclick: () => ir({ t: "movimientos" }) }, "Ver todos los movimientos"));
  return h("main", {}, ...partes);
}
function pedirFechaNueva(d, hoy) {
  const fecha2 = h("input", { type: "date", value: sumarDias(hoy, 14), min: hoy });
  return h(
    "form",
    {
      className: "tarjeta",
      onsubmit: async (e) => {
        e.preventDefault();
        if (!fecha2.value || fecha2.value < hoy) return;
        if (await aplicar({ ...d, config: { ...d.config, fechaLimite: fecha2.value } })) ir({ t: "hoy" });
      }
    },
    campo("Tu fecha ya pas\xF3. \xBFHasta qu\xE9 fecha debe alcanzar ahora?", fecha2),
    h("button", { type: "submit", className: "primario" }, "Guardar fecha")
  );
}
function pantallaMovimientos(d, mesPedido) {
  const mes = mesPedido ?? fechaLocal().slice(0, 7);
  const r = movimientosDelMes(d, mes);
  const cambiar = (m) => ir({ t: "movimientos", mes: m });
  return h(
    "main",
    {},
    encabezado("Movimientos", { t: "hoy" }),
    h(
      "div",
      { className: "fila-chips", style: "align-items:center" },
      h("button", { type: "button", "aria-label": "Mes anterior", onclick: () => cambiar(mesAnterior(mes)) }, icono("atras")),
      h("strong", { style: "flex:2;text-align:center;text-transform:capitalize" }, nombreDeMes(mes)),
      h("button", { type: "button", "aria-label": "Mes siguiente", onclick: () => cambiar(mesSiguiente(mes)) }, icono("adelante"))
    ),
    h(
      "table",
      { className: "resumen" },
      h(
        "tbody",
        {},
        h("tr", {}, h("th", { scope: "row" }, "Ingresos"), h("td", {}, `+ ${formatearMonto(r.ingresos)}`)),
        h("tr", {}, h("th", { scope: "row" }, "Gastos"), h("td", {}, `\u2212 ${formatearMonto(r.gastos)}`)),
        h("tr", {}, h("th", { scope: "row" }, "Total del mes"), h("td", {}, h("strong", {}, formatearMonto(r.total))))
      )
    ),
    r.dias.length ? h("div", {}, ...r.dias.map((dia) => h("div", {}, h("h2", {}, mayuscula(fechaConDia(dia.fecha))), h("ul", { className: "lista" }, ...dia.items.map((i) => filaItem(d, i)))))) : h("p", { className: "nota" }, "No hay movimientos en este mes."),
    h("p", { className: "nota" }, "El signo + o \u2212 indica si suma o resta a tus gastos e ingresos. Transferencias, reembolsos y pagos de tarjeta no se cuentan como gasto.")
  );
}
function pantallaMovimiento(d, id, origen) {
  const mov = origen === "movimiento" ? d.movimientos.find((m) => m.id === id) : void 0;
  const pend = origen === "pendiente" ? d.pendientes.find((p) => p.id === id && p.pagadoEn) : void 0;
  const fecha2 = mov?.fecha ?? pend?.pagadoEn;
  if (!fecha2) return pantallaMovimientos(d);
  const todos = movimientosDelMes(d, fecha2.slice(0, 7)).dias.flatMap((x) => x.items);
  const it = todos.find((x) => x.id === id && x.origen === origen);
  if (!it) return pantallaMovimientos(d);
  const err = h("p", { role: "alert", className: "error" });
  return h(
    "main",
    {},
    encabezado(it.titulo, { t: "movimientos", mes: fecha2.slice(0, 7) }),
    h(
      "div",
      { className: "tarjeta" },
      h("p", { className: "total-cuentas" }, `${SIGNO[it.efecto]} ${formatearMonto(it.montoCentavos)}`),
      h("p", {}, it.detalle),
      h("p", { className: "nota" }, fechaConDia(fecha2))
    ),
    err,
    h(
      "button",
      {
        type: "button",
        className: "peligro",
        onclick: async () => {
          const ok = await confirmar(origen === "pendiente" ? "\xBFQuitar este pago?" : "\xBFBorrar este movimiento?", "El dinero de tus cuentas y el libre se recalculan. Podr\xE1s deshacerlo durante unos segundos.", origen === "pendiente" ? "Quitar pago" : "Borrar");
          if (!ok) return;
          try {
            const nuevo = origen === "pendiente" ? desmarcarPagado(d, id) : borrarMovimiento(d, id);
            if (await aplicar(nuevo, origen === "pendiente" ? "Pago quitado." : "Movimiento borrado.")) ir({ t: "movimientos", mes: fecha2.slice(0, 7) });
          } catch (ex) {
            err.textContent = mensajeError(ex);
          }
        }
      },
      origen === "pendiente" ? "Quitar este pago" : "Borrar este movimiento"
    )
  );
}

// src/ui/gasto.ts
function pestanasDeEntrada(activa) {
  return segmentos([
    { texto: "Gasto", vista: { t: "gasto" }, activo: activa === "gasto" },
    { texto: "Ingreso", vista: { t: "recibir" }, activo: activa === "recibir" }
  ]);
}
var limpiarMonto = (t) => t.replace(/\.$/, "");
function pantallaGasto(d, editarId) {
  const actual = editarId ? d.movimientos.find((m) => m.id === editarId && m.tipo === "gasto") : void 0;
  if (editarId && !actual) return pantallaHoy(d);
  const D = () => app.datos ?? d;
  let monto = actual ? pesosATexto(actual.montoCentavos) : "";
  let categoria = actual ? actual.categoria : categoriaPorDefecto(d);
  let pago = actual ? actual.medio === "tarjeta" || actual.medio === "fiado" ? { tipo: actual.medio, referencia: actual.referencia } : { tipo: "cuenta", cuentaId: actual.cuentaId ?? pagoPorDefectoCuenta(d) } : pagoPorDefecto(d);
  let subcategoria = actual?.subcategoria;
  const usaPareja = !!d.config.usarPareja;
  const cuentaDelPago = () => pago.tipo === "cuenta" ? pago.cuentaId : void 0;
  let ambito = actual?.ambito ?? ambitoPorDefecto(d, { cuentaId: cuentaDelPago(), categoria });
  let ambitoManual = !!actual?.ambito;
  const sugerirAmbito = () => {
    if (!ambitoManual) ambito = ambitoPorDefecto(D(), { cuentaId: cuentaDelPago(), categoria });
  };
  const fecha2 = h("input", { type: "date", value: actual?.fecha ?? fechaLocal() });
  const err = h("p", { role: "alert", className: "error" });
  const zona = h("div", {});
  const pintar3 = () => poner(
    zona,
    campoToque("Monto", parsearMonto(limpiarMonto(monto)) ? formatearMonto(parsearMonto(limpiarMonto(monto))) : void 0, pedirMonto, { activo: !monto, vacio: "Escribir monto" }),
    campoToque("Categor\xEDa", categoria, pedirCategoria, { vacio: "Sin categor\xEDa (opcional)" }),
    categoria ? campoToque("Subcategor\xEDa", subcategoria, pedirSubcategoria, { vacio: "Sin subcategor\xEDa (opcional)" }) : null,
    campoToque("Pagado con", textoDePago(D(), pago), pedirPago),
    usaPareja ? selectorAmbito() : null
  );
  function pedirMonto() {
    abrirTeclado({
      titulo: "Monto",
      valor: monto,
      alAceptar: (t) => {
        monto = t;
        pintar3();
        if (!actual && parsearMonto(limpiarMonto(t)) && categoria === void 0) pedirCategoria();
      }
    });
  }
  function pedirCategoria() {
    elegirOpcion({
      titulo: "Categor\xEDa",
      opciones: [{ clave: "", texto: "Sin categor\xEDa" }, ...d.categorias.map((c) => ({ clave: c, texto: c }))],
      seleccionada: categoria ?? "",
      alElegir: (c) => {
        if ((c || void 0) !== categoria) subcategoria = void 0;
        categoria = c || void 0;
        sugerirAmbito();
        pintar3();
      },
      agregar: {
        texto: "Nueva categor\xEDa",
        alPulsar: () => pedirTexto({
          titulo: "Nueva categor\xEDa",
          etiqueta: "Nombre",
          boton: "Agregar",
          alAceptar: (texto2) => {
            try {
              const nuevo = agregarCategoria(app.datos ?? d, texto2);
              categoria = nuevo.categorias.at(-1);
              void aplicar(nuevo).then(() => pintar3());
            } catch (ex) {
              return mensajeError(ex);
            }
          }
        })
      }
    });
  }
  function pedirSubcategoria() {
    const cat = categoria;
    elegirOpcion({
      titulo: `Subcategor\xEDa de ${cat}`,
      opciones: [{ clave: "", texto: "Sin subcategor\xEDa" }, ...(D().subcategorias[cat] ?? []).map((x) => ({ clave: x, texto: x }))],
      seleccionada: subcategoria ?? "",
      alElegir: (c) => (subcategoria = c || void 0, pintar3()),
      agregar: {
        texto: "Nueva subcategor\xEDa",
        alPulsar: () => pedirTexto({
          titulo: `Nueva subcategor\xEDa de ${cat}`,
          etiqueta: "Nombre",
          boton: "Agregar",
          alAceptar: (texto2) => {
            try {
              const nuevo = agregarSubcategoria(D(), cat, texto2);
              subcategoria = nuevo.subcategorias[cat].at(-1);
              void aplicar(nuevo).then(() => pintar3());
            } catch (ex) {
              return mensajeError(ex);
            }
          }
        })
      }
    });
  }
  function selectorAmbito() {
    return h(
      "div",
      { className: "campo" },
      h("p", { className: "etiqueta" }, "\xBFDE QUI\xC9N ES ESTE GASTO?"),
      h(
        "div",
        { className: "segmentos", role: "group", "aria-label": "\xBFDe qui\xE9n es este gasto?" },
        ...["personal", "pareja"].map(
          (a) => h("button", { type: "button", className: ambito === a ? "activo" : "", "aria-pressed": String(ambito === a), onclick: () => (ambito = a, ambitoManual = true, pintar3()) }, a === "personal" ? "Personal" : "De pareja")
        )
      )
    );
  }
  function pedirPago() {
    elegirOpcion({
      titulo: "Pagado con",
      opciones: opcionesDePago(D()).map((o) => ({ clave: o.clave, texto: o.texto, sub: o.sub })),
      seleccionada: claveDePago(pago),
      alElegir: (c) => {
        const o = opcionesDePago(D()).find((x) => x.clave === c);
        if (o) pago = o.pago;
        sugerirAmbito();
        pintar3();
      },
      agregar: {
        texto: "Agregar forma de pago",
        alPulsar: () => abrirAsistenteFormaPago({ alTerminar: (nueva) => (pago = nueva, sugerirAmbito(), pintar3()) })
      }
    });
  }
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const m = parsearMonto(limpiarMonto(monto));
        if (m === null) return void (err.textContent = "Escribe un monto mayor que cero.");
        if (!fecha2.value) return void (err.textContent = "Elige una fecha.");
        const forma = pago.tipo === "cuenta" ? { medio: "efectivo", cuentaId: pago.cuentaId, referencia: void 0 } : { medio: pago.tipo, cuentaId: void 0, referencia: pago.referencia };
        try {
          const nuevo = actual ? editarGasto(D(), actual.id, { montoCentavos: m, fecha: fecha2.value, categoria, subcategoria: categoria ? subcategoria : void 0, ...usaPareja ? { ambito } : {}, ...forma }) : agregarGasto(D(), { id: nuevoId(), montoCentavos: m, fecha: fecha2.value, categoria, subcategoria: categoria ? subcategoria : void 0, ...usaPareja ? { ambito } : {}, ...forma });
          if (await aplicar(nuevo, actual ? "Gasto corregido." : "Gasto guardado.")) ir({ t: "hoy" });
        } catch (ex) {
          err.textContent = mensajeError(ex, "No se pudo guardar.");
        }
      }
    },
    zona,
    campo("Fecha", fecha2),
    err,
    h("button", { type: "submit", className: "primario" }, "Guardar"),
    h("button", { type: "button", onclick: () => ir({ t: "hoy" }) }, "Cancelar"),
    actual && h(
      "button",
      {
        type: "button",
        className: "peligro",
        onclick: async () => {
          if (!await confirmar("\xBFBorrar este gasto?", "Podr\xE1s deshacerlo durante unos segundos.", "Borrar gasto")) return;
          try {
            if (await aplicar(borrarMovimiento(D(), actual.id), "Gasto borrado.")) ir({ t: "hoy" });
          } catch (ex) {
            err.textContent = mensajeError(ex, "No se pudo borrar.");
          }
        }
      },
      "Borrar gasto"
    )
  );
  pintar3();
  if (!actual) alLlegar(pedirMonto);
  return h("main", {}, encabezado(actual ? "Editar gasto" : "Nuevo gasto", { t: "hoy" }), !actual && pestanasDeEntrada("gasto"), form);
}
function pagoPorDefectoCuenta(d) {
  const p = pagoPorDefecto(d);
  return p.tipo === "cuenta" ? p.cuentaId : d.cuentas[0]?.id ?? "";
}

// src/ui/mas.ts
function filaMenu(texto2, sub2, vista) {
  return h(
    "button",
    { type: "button", className: "campo-toque", onclick: () => ir(vista) },
    h("span", { className: "fila", style: "text-align:left" }, h("strong", {}, texto2), h("span", {}, sub2)),
    icono("adelante")
  );
}
function pantallaMas() {
  return h(
    "main",
    {},
    encabezado("M\xE1s"),
    filaMenu("Resumen", "Gastos por semana y mes, por categor\xEDa", { t: "resumen" }),
    filaMenu("Movimientos", "Todo lo que has registrado, mes por mes", { t: "movimientos" }),
    filaMenu("Mis metas de ahorro", "Con foto, frase y recordatorios", { t: "metas" }),
    filaMenu("Mis ingresos", "Sueldo, trabajo propio y otras fuentes", { t: "ingresos" }),
    filaMenu("Categor\xEDas", "Agrega o cambia tus categor\xEDas de gasto", { t: "categorias" }),
    filaMenu("Respaldo y ajustes", "Respaldar, restaurar, exportar o borrar", { t: "ajustes" })
  );
}
var TEXTO_FRECUENCIA = { semanal: "cada semana", quincenal: "cada quincena", mensual: "cada mes", irregular: "sin fecha fija" };
var TIPOS_FUENTE2 = [
  { clave: "sueldo", texto: "Sueldo" },
  { clave: "propio", texto: "Trabajo propio" },
  { clave: "otro", texto: "Otro" }
];
function resumenFuente(f, hoy) {
  const cobro = siguienteCobro(f, hoy);
  const monto = f.montosQuincena && f.montosQuincena[0] !== f.montosQuincena[1] ? `${formatearMonto(f.montosQuincena[0])} y ${formatearMonto(f.montosQuincena[1])} por quincena` : f.montoMensualCentavos ? `${formatearMonto(f.montoMensualCentavos)} al mes` : f.montoCentavos ? `${formatearMonto(f.montoCentavos)}${f.frecuencia === "semanal" ? " por semana" : ""}` : "Monto variable";
  const bruto = f.brutoCentavos && f.descuentos ? `Bruto ${formatearMonto(f.brutoCentavos)}, descuentos ${formatearMonto(totalDescuentos(f.brutoCentavos, f.descuentos))}` : "";
  return [monto, bruto, TEXTO_FRECUENCIA[f.frecuencia], cobro ? `pr\xF3ximo cobro ${fechaLarga(cobro)}` : ""].filter(Boolean).join(" \xB7 ");
}
function formularioFuente(o) {
  const { d, editar } = o;
  const err = h("p", { role: "alert", className: "error" });
  const nombre = h("input", { type: "text", autocomplete: "off", value: editar?.nombre ?? "" });
  const tipo = baldosasElegir(TIPOS_FUENTE2, editar?.tipo ?? "sueldo", (c) => {
    if (!nombre.value.trim() || TIPOS_FUENTE2.some((t) => t.texto === nombre.value)) nombre.value = TIPOS_FUENTE2.find((t) => t.clave === c)?.texto ?? "";
    pintar3();
  }, "Tipo de ingreso");
  if (!editar && !nombre.value) nombre.value = "Sueldo";
  const fijo = baldosasElegir([{ clave: "si", texto: "S\xED, es fijo" }, { clave: "no", texto: "No, var\xEDa" }], !editar || editar.frecuencia !== "irregular" ? "si" : "no", () => pintar3(), "\xBFEs un ingreso fijo?");
  const frecuencia = baldosasElegir(
    [{ clave: "mensual", texto: "Cada mes" }, { clave: "quincenal", texto: "Cada quincena" }, { clave: "semanal", texto: "Cada semana" }],
    editar && editar.frecuencia !== "irregular" ? editar.frecuencia : "mensual",
    () => pintar3(),
    "\xBFCada cu\xE1nto cobras?"
  );
  const distintas = !!editar?.montosQuincena && editar.montosQuincena[0] !== editar.montosQuincena[1];
  const igual = baldosasElegir([{ clave: "igual", texto: "S\xED, lo mismo" }, { clave: "distinta", texto: "No, distinto" }], distintas ? "distinta" : "igual", () => pintar3(), "\xBFCobras lo mismo en cada quincena?");
  const inicialMonto = editar?.montoMensualCentavos ?? editar?.montoCentavos;
  const monto = campoMonto(inicialMonto ? pesosATexto(inicialMonto) : "");
  const q1 = campoMonto(distintas && editar?.montosQuincena ? pesosATexto(editar.montosQuincena[0]) : "");
  const q2 = campoMonto(distintas && editar?.montosQuincena ? pesosATexto(editar.montosQuincena[1]) : "");
  const proximo = h("input", { type: "date", value: editar?.proximoCobro ?? "" });
  const zona = h("div", {});
  const conDescuentos = baldosasElegir([{ clave: "si", texto: "S\xED, me descuentan" }, { clave: "no", texto: "No" }], editar?.descuentos ? "si" : "no", () => pintar3(), "\xBFTe descuentan impuestos o aportes de la n\xF3mina?");
  const bruto = campoMonto(editar?.brutoCentavos ? pesosATexto(editar.brutoCentavos) : "");
  const resumen2 = h("p", { className: "tarjeta", "aria-live": "polite" });
  const listaFilas = h("div", {});
  const filas = [];
  const guardados = new Map((editar?.descuentos ?? []).map((x) => [x.id, x]));
  const nuevaFila = (id, nom, t, valorTexto, activo, esPrestamo, personalizado) => {
    const fila = {
      id,
      tipo: t,
      esPrestamo,
      personalizado,
      activo: h("input", { type: "checkbox", checked: activo, "aria-label": `Incluir ${nom}`, onchange: () => (actualizarResumen(), void 0) }),
      nombre: h("input", { type: "text", value: nom, autocomplete: "off", "aria-label": "Nombre del descuento" }),
      valor: h("input", { type: "text", inputMode: "decimal", value: valorTexto, autocomplete: "off", placeholder: "0" })
    };
    if (personalizado) {
      fila.tipoSel = h("select", { "aria-label": "Tipo de descuento" });
      fila.tipoSel.append(h("option", { value: "monto", selected: t === "monto" }, "Monto fijo (RD$)"), h("option", { value: "porcentaje", selected: t === "porcentaje" }, "Porcentaje del sueldo (%)"));
      fila.tipoSel.addEventListener("change", () => (fila.tipo = fila.tipoSel.value, pintarFilas(), actualizarResumen()));
    }
    fila.valor.setAttribute("aria-label", `Valor de ${nom}`);
    fila.valor.addEventListener("input", actualizarResumen);
    fila.nombre.addEventListener("input", actualizarResumen);
    filas.push(fila);
  };
  for (const base of DESCUENTOS_BASE) {
    const g = guardados.get(base.clave);
    const t = g?.tipo ?? base.tipo;
    const v = g ? g.valor : base.valor;
    nuevaFila(base.clave, g?.nombre ?? base.nombre, t, v ? t === "porcentaje" ? (v / 100).toFixed(2) : pesosATexto(v) : "", g ? true : !editar && (base.clave === "sfs" || base.clave === "afp"), !!base.esPrestamo, false);
  }
  for (const g of editar?.descuentos ?? []) {
    if (DESCUENTOS_BASE.some((b) => b.clave === g.id)) continue;
    nuevaFila(g.id, g.nombre, g.tipo, g.tipo === "porcentaje" ? (g.valor / 100).toFixed(2) : pesosATexto(g.valor), true, !!g.esPrestamo, true);
  }
  const leerDescuentos = () => {
    const lista2 = [];
    for (const f of filas) {
      if (!f.activo.checked) continue;
      const v = f.tipo === "porcentaje" ? parsearPorcentaje(f.valor.value) : parsearMonto(f.valor.value);
      if (v === null || !f.nombre.value.trim()) return null;
      lista2.push({ id: f.id, nombre: f.nombre.value.trim(), tipo: f.tipo, valor: v, ...f.esPrestamo ? { esPrestamo: true } : {} });
    }
    return lista2;
  };
  const netoActual = () => {
    const b = parsearMonto(bruto.value);
    const ds = leerDescuentos();
    if (b === null || ds === null) return null;
    return calcularNeto(b, ds);
  };
  function actualizarResumen() {
    const b = parsearMonto(bruto.value);
    const ds = leerDescuentos();
    if (b === null) return void (resumen2.textContent = "Escribe tu sueldo bruto para ver cu\xE1nto te depositan.");
    if (ds === null) return void (resumen2.textContent = "Revisa los descuentos marcados: cada uno necesita un valor.");
    const t = totalDescuentos(b, ds);
    resumen2.textContent = t > b ? "Los descuentos son m\xE1s que tu sueldo. Rev\xEDsalos." : `Descuentos: ${formatearMonto(t)}. Te depositan: ${formatearMonto(b - t)} al mes.`;
  }
  function pintarFilas() {
    listaFilas.replaceChildren(
      ...filas.map(
        (f) => h(
          "div",
          { className: "tarjeta" },
          h("label", { className: "radio" }, f.activo, f.nombre),
          f.tipoSel ?? null,
          h("div", { className: "monto" }, h("span", { "aria-hidden": "true" }, f.tipo === "porcentaje" ? "%" : "RD$"), f.valor),
          f.esPrestamo ? h("p", { className: "nota" }, "Un pr\xE9stamo que te descuentan de la n\xF3mina. No lo agregues tambi\xE9n en Deudas como cuota: ya sale de tu sueldo antes de que te depositen.") : null
        )
      )
    );
  }
  pintarFilas();
  function pintar3() {
    const hijos = [];
    const esFijo = fijo.valor() !== "no";
    const descuenta = esFijo && tipo.valor() === "sueldo" && conDescuentos.valor() === "si";
    if (!esFijo) {
      hijos.push(campo("\xBFCu\xE1nto recibes al mes, m\xE1s o menos? (opcional)", conSigno(monto), "Un promedio basta. No se suma a tu libre."));
    } else {
      if (tipo.valor() === "sueldo") {
        hijos.push(h("p", { className: "etiqueta" }, "\xBFTE DESCUENTAN IMPUESTOS O APORTES DE LA N\xD3MINA?"), conDescuentos.el);
      }
      if (descuenta) {
        hijos.push(
          campo("Sueldo bruto al mes (antes de descuentos)", conSigno(bruto), "Lo que dice tu contrato o tu volante de pago."),
          h("h2", {}, "Descuentos"),
          h("p", { className: "nota" }, "Marca los que te hacen y ajusta el valor. Los porcentajes de seguro de salud (3.04 %) y pensi\xF3n (2.87 %) son los m\xE1s comunes, pero tu volante de pago manda. Si tu sueldo es alto, estos aportes tienen un tope: revisa tu volante. El ISR escr\xEDbelo tal como aparece ah\xED."),
          listaFilas,
          h("button", { type: "button", className: "secundario", onclick: () => (nuevaFila(nuevoId(), "", "monto", "", true, false, true), pintarFilas(), actualizarResumen()) }, "+ Agregar otro descuento"),
          resumen2
        );
        actualizarResumen();
      }
      const f = frecuencia.valor();
      hijos.push(h("p", { className: "etiqueta" }, "\xBFCADA CU\xC1NTO COBRAS?"), frecuencia.el);
      if (f === "quincenal") {
        hijos.push(h("p", { className: "etiqueta" }, "\xBFCOBRAS LO MISMO EN CADA QUINCENA?"), igual.el);
        if (igual.valor() === "distinta") hijos.push(campo("Primera quincena (del 1 al 15)", conSigno(q1), "Lo que te depositan, ya con descuentos."), campo("Segunda quincena (del 16 al 30)", conSigno(q2)));
        else if (!descuenta) hijos.push(campo("Monto que recibes al mes (total)", conSigno(monto), "Se divide en dos quincenas iguales."));
        else hijos.push(h("p", { className: "nota" }, "Lo que te depositan al mes se divide en dos quincenas iguales."));
      } else if (f === "semanal") {
        hijos.push(campo("Monto que recibes cada semana", conSigno(monto)));
      } else if (!descuenta) {
        hijos.push(campo("Monto que recibes al mes", conSigno(monto)));
      }
      hijos.push(campo("\xBFCu\xE1ndo cobras la pr\xF3xima vez?", proximo));
    }
    zona.replaceChildren(...hijos);
  }
  pintar3();
  const leer2 = (t) => t.trim() === "" ? void 0 : parsearMonto(t);
  return h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const esFijo = fijo.valor() !== "no";
        const f = esFijo ? frecuencia.valor() : "irregular";
        const descuenta = esFijo && tipo.valor() === "sueldo" && conDescuentos.valor() === "si";
        let datos = { brutoCentavos: void 0, descuentos: void 0 };
        let netoMensual;
        if (descuenta) {
          const b = parsearMonto(bruto.value);
          if (b === null) return void (err.textContent = "Escribe tu sueldo bruto, por ejemplo 50,000.");
          const ds = leerDescuentos();
          if (ds === null) return void (err.textContent = "Revisa los descuentos marcados: cada uno necesita nombre y un valor v\xE1lido.");
          datos = { brutoCentavos: b, descuentos: ds };
          netoMensual = netoActual() ?? void 0;
        }
        if (!esFijo) {
          const m = leer2(monto.value);
          if (m === null) return void (err.textContent = "El monto no es v\xE1lido.");
          datos = { ...datos, frecuencia: "irregular", montoMensualCentavos: m, montoCentavos: void 0, montosQuincena: void 0, proximoCobro: void 0 };
        } else {
          if (!proximo.value) return void (err.textContent = "Elige la fecha del pr\xF3ximo cobro.");
          if (f === "quincenal" && igual.valor() === "distinta") {
            const a = leer2(q1.value);
            const b = leer2(q2.value);
            if (!a || !b) return void (err.textContent = "Escribe el monto de las dos quincenas.");
            datos = { ...datos, frecuencia: f, montosQuincena: [a, b], montoMensualCentavos: a + b, montoCentavos: a };
          } else {
            const m = descuenta ? netoMensual : leer2(monto.value);
            if (m === null) return void (err.textContent = "El monto no es v\xE1lido.");
            if (f === "quincenal") datos = { ...datos, frecuencia: f, montoMensualCentavos: m, montosQuincena: m === void 0 ? void 0 : repartirQuincena(m), montoCentavos: m === void 0 ? void 0 : repartirQuincena(m)[0] };
            else if (f === "semanal") datos = { ...datos, frecuencia: f, montoCentavos: m, montoMensualCentavos: void 0, montosQuincena: void 0 };
            else datos = { ...datos, frecuencia: f, montoMensualCentavos: m, montoCentavos: m, montosQuincena: void 0 };
          }
          datos.proximoCobro = proximo.value;
        }
        const base = { nombre: nombre.value, tipo: tipo.valor(), ...datos };
        try {
          const nuevo = editar ? editarFuente(d, editar.id, base) : agregarFuente(d, { id: nuevoId(), frecuencia: "mensual", ...base });
          if (await aplicar(nuevo)) o.alTerminar();
        } catch (ex) {
          err.textContent = mensajeError(ex);
        }
      }
    },
    h("p", { className: "etiqueta" }, "TIPO DE INGRESO"),
    tipo.el,
    campo("Nombre", nombre, "Por ejemplo: Sueldo Colmado, Ventas, Pensi\xF3n."),
    h("p", { className: "etiqueta" }, "\xBFES UN INGRESO FIJO?"),
    fijo.el,
    zona,
    h("p", { className: "nota" }, "Los montos sirven para rellenar m\xE1s r\xE1pido cuando recibas dinero; no se suman a tu libre."),
    err,
    h("button", { type: "submit", className: "primario" }, "Guardar"),
    h("button", { type: "button", onclick: o.alCancelar }, "Cancelar"),
    editar && h(
      "button",
      {
        type: "button",
        className: "peligro",
        onclick: async () => {
          if (!await confirmar("\xBFBorrar esta fuente?", "Los ingresos que ya registraste se conservan.", "Borrar fuente")) return;
          try {
            if (await aplicar(borrarFuente(d, editar.id), "Fuente borrada.")) o.alTerminar();
          } catch (ex) {
            err.textContent = mensajeError(ex);
          }
        }
      },
      "Borrar fuente"
    )
  );
}
function pantallaIngresos(d) {
  const hoy = fechaLocal();
  return h(
    "main",
    {},
    encabezado("Mis ingresos", { t: "mas" }),
    h("p", { className: "nota" }, "Son un cat\xE1logo para recibir dinero m\xE1s r\xE1pido y sugerir tu fecha l\xEDmite. Tu libre se calcula solo con el dinero que ya tienes."),
    d.fuentes.length ? h(
      "ul",
      { className: "lista" },
      ...d.fuentes.map(
        (f) => h(
          "li",
          { className: "bloque" },
          h("div", { className: "fila" }, h("strong", {}, f.nombre), h("span", {}, resumenFuente(f, hoy))),
          h("div", { className: "botones" }, h("button", { type: "button", onclick: () => ir({ t: "fuente", editarId: f.id }) }, "Editar"))
        )
      )
    ) : h("p", { className: "tarjeta" }, "A\xFAn no registras fuentes de ingreso."),
    h("button", { type: "button", className: "primario", onclick: () => ir({ t: "fuente" }) }, "+ Agregar fuente de ingreso")
  );
}
function pantallaFuente(d, editarId) {
  const editar = editarId ? d.fuentes.find((f) => f.id === editarId) : void 0;
  if (editarId && !editar) return pantallaIngresos(d);
  const volver2 = () => ir({ t: "ingresos" });
  return h("main", {}, encabezado(editar ? "Editar fuente" : "Fuente de ingreso", { t: "ingresos" }), formularioFuente({ d, editar, alTerminar: volver2, alCancelar: volver2 }));
}
function pantallaCategorias(d) {
  const err = h("p", { role: "alert", className: "error" });
  const intentar = async (f, msg) => {
    try {
      await aplicar(f(), msg);
      ir({ t: "categorias" });
    } catch (ex) {
      err.textContent = mensajeError(ex);
    }
  };
  const pedir2 = (titulo, etiqueta, valor, boton, f, msg) => pedirTexto({
    titulo,
    etiqueta,
    valor,
    boton,
    alAceptar: (t) => {
      try {
        void aplicar(f(t), msg);
      } catch (ex) {
        return mensajeError(ex);
      }
    }
  });
  const tarjetaCategoria = (c) => {
    const subs = d.subcategorias[c] ?? [];
    return h(
      "details",
      { className: "tarjeta" },
      h("summary", {}, `${c}${subs.length ? ` (${subs.length})` : ""}`),
      h("p", { className: "etiqueta" }, "SUBCATEGOR\xCDAS"),
      subs.length ? h(
        "ul",
        { className: "lista" },
        ...subs.map(
          (x) => h(
            "li",
            {},
            h("span", {}, x),
            h(
              "div",
              { className: "botones", style: "margin:0" },
              h("button", { type: "button", "aria-label": `Cambiar el nombre de ${x}`, onclick: () => pedir2("Cambiar nombre", "Nuevo nombre", x, "Guardar", (t) => renombrarSubcategoria(d, c, x, t), "Subcategor\xEDa renombrada.") }, "Cambiar"),
              h("button", { type: "button", className: "peligro", "aria-label": `Quitar ${x}`, onclick: () => void intentar(() => borrarSubcategoria(d, c, x), "Subcategor\xEDa quitada.") }, "Quitar")
            )
          )
        )
      ) : h("p", { className: "nota" }, "A\xFAn no tiene subcategor\xEDas. Son opcionales."),
      h("button", { type: "button", className: "secundario", onclick: () => pedir2(`Nueva subcategor\xEDa de ${c}`, "Nombre", void 0, "Agregar", (t) => agregarSubcategoria(d, c, t), "Subcategor\xEDa agregada.") }, "+ Agregar subcategor\xEDa"),
      d.config.usarPareja ? h(
        "label",
        { className: "radio" },
        h("input", { type: "checkbox", checked: d.categoriasPareja.includes(c), onchange: (e) => void aplicar(marcarCategoriaPareja(d, c, e.target.checked), "Listo.") }),
        "Por defecto, estos gastos son de pareja"
      ) : null,
      h(
        "div",
        { className: "botones" },
        h("button", { type: "button", "aria-label": `Cambiar el nombre de ${c}`, onclick: () => pedir2("Cambiar nombre", "Nuevo nombre", c, "Guardar", (t) => renombrarCategoria(d, c, t), "Categor\xEDa renombrada.") }, "Cambiar nombre"),
        h("button", { type: "button", className: "peligro", "aria-label": `Quitar ${c}`, onclick: () => void intentar(() => borrarCategoria(d, c), "Categor\xEDa quitada.") }, "Quitar categor\xEDa")
      )
    );
  };
  return h(
    "main",
    {},
    encabezado("Categor\xEDas", { t: "mas" }),
    h("p", { className: "nota" }, "Estas son las categor\xEDas que ves al registrar un gasto. Toca una para ver o agregar sus subcategor\xEDas. Si cambias un nombre, tambi\xE9n se cambia en tus gastos anteriores."),
    ...d.categorias.map(tarjetaCategoria),
    err,
    h("button", { type: "button", className: "primario", onclick: () => pedir2("Nueva categor\xEDa", "Nombre", void 0, "Agregar", (t) => agregarCategoria(d, t), "Categor\xEDa agregada.") }, "+ Agregar categor\xEDa")
  );
}

// src/ui/inicio.ts
var paso = null;
var sub = null;
function progreso(n) {
  return h(
    "div",
    { className: "progreso", role: "progressbar", "aria-label": "Registro inicial", "aria-valuemin": "1", "aria-valuemax": String(PASOS_INICIO), "aria-valuenow": String(n) },
    h("div", { className: "progreso-barra" }, h("div", { style: `width:${n / PASOS_INICIO * 100}%` })),
    h("p", {}, `Paso ${n} de ${PASOS_INICIO}`)
  );
}
async function irPaso(d, n) {
  if (await aplicar({ ...d, config: { ...d.config, pasoInicio: n } })) {
    paso = n;
    sub = null;
    render();
    window.scrollTo(0, 0);
  }
}
var terminarSub = () => {
  sub = null;
  render();
};
async function quitar(f) {
  try {
    await aplicar(f());
    render();
  } catch (ex) {
    mostrarAviso(mensajeError(ex), null);
  }
}
function listaQuitar(items) {
  return h(
    "ul",
    { className: "lista" },
    ...items.map(
      (i) => h(
        "li",
        {},
        h("div", { className: "fila" }, h("strong", {}, i.titulo), ...i.lineas.map((l) => h("span", {}, l))),
        h("button", { type: "button", className: "peligro", "aria-label": `Quitar ${i.titulo}`, onclick: i.alQuitar }, "Quitar")
      )
    )
  );
}
function pantallaInicio() {
  if (!app.datos) {
    paso = null;
    sub = null;
  }
  const d = app.datos ?? (app.datos = crearDatosVacios(fechaLocal()));
  const n = paso ??= pasoInicial(d);
  const atras = n > 1 ? () => void irPaso(d, n - 1) : void 0;
  if (sub) {
    const titulos = { cuenta: "Agregar cuenta", fuente: "Fuente de ingreso", deuda: "Agregar deuda" };
    const f = sub.k === "cuenta" ? formularioCuenta({ d, inicial: { tipo: sub.tipo, banco: sub.banco }, alTerminar: terminarSub, alCancelar: terminarSub }) : sub.k === "fuente" ? formularioFuente({ d, alTerminar: terminarSub, alCancelar: terminarSub }) : formularioDeuda({ d, alTerminar: terminarSub, alCancelar: terminarSub });
    return h("main", {}, progreso(n), encabezado(titulos[sub.k], terminarSub), f);
  }
  if (n === 1) {
    const saldos = calcularSaldosPorCuenta(d);
    const errRest = h("p", { role: "alert", className: "error" });
    const tiene = d.cuentas.length > 0;
    const tus = tiene ? h(
      "div",
      {},
      h("h2", {}, "Tus cuentas"),
      listaQuitar(
        d.cuentas.map((c) => ({
          titulo: c.nombre,
          lineas: [`${etiquetaCuenta(c)}${c.banco && c.banco !== c.nombre ? ` \xB7 ${c.banco}` : ""}${cuentaCuentaParaLibre(c) ? "" : " \xB7 no cuenta en tu libre"}`, formatearMonto(saldos.get(c.id) ?? 0)],
          alQuitar: () => void quitar(() => borrarCuenta(d, c.id))
        }))
      ),
      h("p", { className: "nota" }, `Dinero total: ${formatearMonto(calcularSaldo(d))}`),
      h("button", { type: "button", className: "primario", onclick: () => void irPaso(d, 2) }, "Siguiente")
    ) : h("p", { className: "nota" }, "Necesitas al menos una cuenta. Si solo tienes efectivo, agr\xE9galo y puedes poner 0.");
    return h(
      "main",
      {},
      progreso(1),
      h("h1", {}, "\xBFD\xF3nde tienes tu dinero?"),
      h("p", {}, "Agrega cada lugar donde guardas dinero: primero eliges qu\xE9 tipo es (ahorros, inversiones, corriente\u2026), luego el banco y cu\xE1nto tienes."),
      tus,
      h(
        "button",
        { type: "button", className: tiene ? "secundario" : "primario", onclick: () => abrirAsistenteFormaPago({ soloCuentas: true, alTerminar: () => render() }) },
        tiene ? "+ Agregar otra cuenta" : "+ Agregar una cuenta"
      ),
      h("details", {}, h("summary", {}, "\xBFYa tienes un respaldo? Restaurarlo"), bloqueRestaurar(errRest), errRest)
    );
  }
  if (n === 2) {
    const hoy2 = fechaLocal();
    return h(
      "main",
      {},
      progreso(2),
      encabezado("\xBFDe d\xF3nde te llega dinero?", atras),
      h("p", {}, "Sueldo, trabajo por tu cuenta u otros ingresos. Sirven para rellenar tu monto m\xE1s r\xE1pido y sugerir hasta cu\xE1ndo debe alcanzar. No se suman a tu libre."),
      d.fuentes.length ? listaQuitar(d.fuentes.map((f) => ({ titulo: f.nombre, lineas: [resumenFuente(f, hoy2)], alQuitar: () => void quitar(() => borrarFuente(d, f.id)) }))) : null,
      h("button", { type: "button", className: "secundario", onclick: () => (sub = { k: "fuente" }, render()) }, "+ Agregar fuente de ingreso"),
      h("button", { type: "button", className: "primario", onclick: () => void irPaso(d, 3) }, d.fuentes.length ? "Siguiente" : "No tengo ingresos fijos")
    );
  }
  if (n === 3) {
    return h(
      "main",
      {},
      progreso(3),
      encabezado("\xBFTienes deudas?", atras),
      h("p", {}, "Tarjetas de cr\xE9dito, pr\xE9stamos de banco u otras. Anota cu\xE1nto debes y cu\xE1nto pagas cada vez. El saldo es solo para que lo veas."),
      d.deudas.length ? listaQuitar(d.deudas.map((u) => ({ titulo: u.nombre, lineas: resumenDeuda(d, u), alQuitar: () => void quitar(() => borrarDeuda(d, u.id)) }))) : null,
      h("button", { type: "button", className: "secundario", onclick: () => (sub = { k: "deuda" }, render()) }, "+ Agregar deuda"),
      h("button", { type: "button", className: "primario", onclick: () => void irPaso(d, 4) }, d.deudas.length ? "Siguiente" : "No tengo deudas")
    );
  }
  const hoy = fechaLocal();
  const sugerida = fechaLimiteSugerida(d.fuentes, hoy);
  const fecha2 = h("input", { type: "date", value: sugerida ?? d.config.fechaLimite, min: hoy });
  const vista = h("p", { className: "tarjeta" });
  const err = h("p", { role: "alert", className: "error" });
  const pintarVista = () => {
    if (!fecha2.value || fecha2.value < hoy) return void (vista.textContent = "Elige una fecha de hoy o posterior.");
    const r = calcularLibre({ ...d, config: { ...d.config, fechaLimite: fecha2.value } }, hoy);
    vista.textContent = r.libre < 0 ? `Con lo que registraste, te faltar\xEDan ${formatearMonto(r.faltan)} para cubrir tus pagos.` : `Con lo que registraste, tendr\xEDas libres ${formatearMonto(r.libre)}${r.guiaDiaria !== null ? ` (unos ${formatearMonto(r.guiaDiaria)} por d\xEDa)` : ""}.`;
  };
  fecha2.addEventListener("input", pintarVista);
  pintarVista();
  const terminar = async (luego) => {
    try {
      if (await aplicar(completarInicio(d, fecha2.value, hoy))) {
        paso = null;
        ir(luego === "hoy" ? { t: "hoy" } : { t: "pendiente" });
      }
    } catch (ex) {
      err.textContent = mensajeError(ex);
    }
  };
  return h(
    "main",
    {},
    progreso(4),
    encabezado("\xBFHasta cu\xE1ndo debe alcanzar?", atras),
    h("p", {}, sugerida ? "Te sugerimos tu pr\xF3ximo cobro: el d\xEDa en que vuelve a entrar dinero." : "Elige la fecha hasta la que quieres que te alcance el dinero, por ejemplo tu pr\xF3ximo cobro."),
    campo("Fecha l\xEDmite", fecha2),
    vista,
    h("p", { className: "nota" }, "Luego puedes agregar pagos como luz y renta en la pesta\xF1a Pagos."),
    err,
    h("button", { type: "button", className: "primario", onclick: () => void terminar("hoy") }, "Empezar"),
    h("button", { type: "button", className: "secundario", onclick: () => void terminar("pendiente") }, "Empezar y agregar un pago pendiente")
  );
}

// src/ui/metas.ts
var TEXTO_RECORDATORIO = { diario: "Cada d\xEDa", semanal: "Cada semana", mensual: "Cada mes", nunca: "Sin recordatorio" };
function barraMeta(a) {
  const p = progresoMeta(a);
  return h(
    "div",
    {},
    h("div", { className: "progreso-barra", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(p.porcentaje), "aria-label": `Avance de ${a.nombre}` }, h("div", { style: `width:${p.porcentaje}%` })),
    h("p", { className: "nota" }, p.lograda ? `\u2713 Meta lograda \xB7 ${formatearMonto(a.monto)}` : `${formatearMonto(a.ahorrado)} de ${formatearMonto(a.monto)} \xB7 ${p.porcentaje} % \xB7 faltan ${formatearMonto(p.falta)}`)
  );
}
function aportar(d, a) {
  abrirTeclado({
    titulo: `Aportar a ${a.nombre}`,
    valor: "",
    alAceptar: async (texto2) => {
      const m = parsearMonto(texto2);
      if (m === null) return void mostrarAviso("Escribe un monto mayor que cero.", null);
      try {
        await aplicar(aportarMeta(d, a.id, m), `Apartaste ${formatearMonto(m)} para ${a.nombre}.`);
      } catch (ex) {
        mostrarAviso(mensajeError(ex), null);
      }
    }
  });
}
function tarjetaMeta(d, a) {
  const p = progresoMeta(a);
  return h(
    "div",
    { className: "tarjeta meta" },
    a.imagen ? h("img", { className: "foto-meta", src: a.imagen, alt: `Foto de la meta ${a.nombre}` }) : null,
    h("h3", {}, a.nombre ?? "Meta"),
    a.frase ? h("p", { className: "frase" }, `\u201C${a.frase}\u201D`) : null,
    barraMeta(a),
    h("p", { className: "nota" }, `Recordatorio: ${TEXTO_RECORDATORIO[a.recordatorio ?? "nunca"]}`),
    h(
      "div",
      { className: "botones" },
      p.lograda ? null : h("button", { type: "button", className: "primario", "aria-label": `Aportar a ${a.nombre}`, onclick: () => aportar(d, a) }, "Aportar"),
      h("button", { type: "button", "aria-label": `Editar ${a.nombre}`, onclick: () => ir({ t: "apartado", editarId: a.id }) }, "Editar")
    )
  );
}
function pantallaMetas(d) {
  const metas = d.apartados.filter((a) => a.tipo === "meta");
  return h(
    "main",
    {},
    encabezado("Mis metas de ahorro", { t: "mas" }),
    h("p", { className: "nota" }, "Ponle nombre y foto a lo que quieres lograr. Cada aporte cuenta, por peque\xF1o que sea."),
    ...metas.length ? metas.map((a) => tarjetaMeta(d, a)) : [h("p", { className: "nota" }, "Todav\xEDa no tienes metas. Crea la primera: un viaje, una casa, lo que te ilusione.")],
    h("button", { type: "button", className: "primario", onclick: () => ir({ t: "apartado", nuevoTipo: "meta" }) }, "+ Nueva meta")
  );
}

// src/ui/pagos.ts
var mostrarError = (texto2) => mostrarAviso(texto2, null);
function selectorCuenta(d, titulo = "Pagar desde") {
  const p = pagoPorDefecto(d);
  let id = p.tipo === "cuenta" ? p.cuentaId : d.cuentas[0]?.id;
  const zona = h("div", {});
  const pintar3 = () => zona.replaceChildren(
    campoToque(
      titulo,
      d.cuentas.find((c) => c.id === id)?.nombre,
      () => elegirOpcion({ titulo, opciones: d.cuentas.map((c) => ({ clave: c.id, texto: c.nombre, sub: c.banco === c.nombre ? void 0 : c.banco })), seleccionada: id, alElegir: (c) => (id = c, pintar3()) })
    )
  );
  if (d.cuentas.length > 1) pintar3();
  return { el: zona, valor: () => id };
}
function conCuenta(d, titulo, siguiente) {
  if (d.cuentas.length <= 1) return siguiente(d.cuentas[0]?.id);
  const p = pagoPorDefecto(d);
  elegirOpcion({
    titulo,
    opciones: d.cuentas.map((c) => ({ clave: c.id, texto: c.nombre, sub: c.banco === c.nombre ? void 0 : c.banco })),
    seleccionada: p.tipo === "cuenta" ? p.cuentaId : void 0,
    alElegir: (id) => siguiente(id)
  });
}
var CLASES2 = [
  { valor: "consumo", texto: "Gasto normal (luz, renta, otros)" },
  { valor: "prestamo", texto: "Pr\xE9stamo que debo devolver" },
  { valor: "deudaAnterior", texto: "Deuda anterior de tarjeta" },
  { valor: "san", texto: "Aporte a un san" }
];
var REPETICIONES2 = [
  { valor: "", texto: "No se repite" },
  { valor: "semanal", texto: "Cada semana" },
  { valor: "quincenal", texto: "Cada 15 d\xEDas" },
  { valor: "mensual", texto: "Cada mes" }
];
var TEXTO_REP = { semanal: "cada semana", quincenal: "cada 15 d\xEDas", mensual: "cada mes" };
var TEXTO_CLASE = {
  consumo: "Gasto",
  prestamo: "Pr\xE9stamo",
  deudaAnterior: "Deuda anterior",
  san: "San"
};
function montoOCero(t) {
  if (t.trim() === "" || /^0+(\.0+)?$/.test(t.trim())) return 0;
  return parsearMonto(t);
}
var porFecha = (a, b) => a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : 0;
function volver() {
  return h("button", { type: "button", onclick: () => ir({ t: "pagos" }) }, "Cancelar");
}
function pantallaPagos(d) {
  const hoy = fechaLocal();
  const partes = [encabezado("Pagos")];
  partes.push(h("h2", {}, "Pendientes"));
  const sinPagar = d.pendientes.filter((p) => !p.pagadoEn).sort(porFecha);
  if (!sinPagar.length) partes.push(h("p", { className: "nota" }, "No tienes pagos pendientes registrados."));
  else {
    partes.push(
      h(
        "ul",
        { className: "lista" },
        ...sinPagar.map((p) => {
          const vencido = p.vence < hoy;
          return h(
            "li",
            { className: "bloque" },
            h(
              "div",
              { className: "fila" },
              h("strong", {}, `${p.nombre} \xB7 ${formatearMonto(p.montoCentavos)}`),
              h(
                "span",
                {},
                `${vencido ? "\u26A0 Vencido: " : "Vence: "}${fechaLarga(p.vence)} \xB7 ${TEXTO_CLASE[p.clase]}${p.repeticion ? ` \xB7 se repite ${TEXTO_REP[p.repeticion]}` : ""}`
              )
            ),
            h(
              "div",
              { className: "botones" },
              h(
                "button",
                {
                  type: "button",
                  className: "primario",
                  onclick: async () => {
                    if (p.clase === "deudaAnterior") return ir({ t: "pagarPendiente", id: p.id });
                    conCuenta(d, "Pagar desde", async (cuentaId) => {
                      try {
                        if (await aplicar(marcarPagado(d, p.id, hoy, p.repeticion ? nuevoId() : void 0, cuentaId), `Pagado: ${p.nombre}.`)) ir({ t: "pagos" });
                      } catch (ex) {
                        mostrarError(mensajeError(ex));
                      }
                    });
                  }
                },
                "Marcar pagado"
              ),
              h("button", { type: "button", onclick: () => ir({ t: "pendiente", editarId: p.id }) }, "Editar")
            )
          );
        })
      )
    );
  }
  partes.push(h("button", { type: "button", onclick: () => ir({ t: "pendiente" }) }, "+ Agregar pago pendiente"));
  const pagados = d.pendientes.filter((p) => p.pagadoEn).sort((a, b) => a.pagadoEn < b.pagadoEn ? 1 : -1).slice(0, 10);
  if (pagados.length) {
    partes.push(
      h(
        "details",
        {},
        h("summary", {}, "Pagados recientemente"),
        h(
          "ul",
          { className: "lista" },
          ...pagados.map(
            (p) => h(
              "li",
              {},
              h("div", { className: "fila" }, h("strong", {}, `${p.nombre} \xB7 ${formatearMonto(p.montoCentavos)}`), h("span", {}, `Pagado el ${fechaLarga(p.pagadoEn)}`)),
              h(
                "button",
                {
                  type: "button",
                  onclick: async () => {
                    try {
                      if (await aplicar(desmarcarPagado(d, p.id), "Pago deshecho.")) ir({ t: "pagos" });
                    } catch (ex) {
                      mostrarError(mensajeError(ex));
                    }
                  }
                },
                "Quitar pago"
              )
            )
          )
        )
      )
    );
  }
  partes.push(h("h2", {}, "Mis deudas"));
  if (!d.deudas.length) partes.push(h("p", { className: "nota" }, "No tienes deudas registradas."));
  else {
    const rd = resumenDeudas(d, hoy);
    const SIMBOLO = { alDia: "\u2713", porVencer: "\u26A0", vencida: "\u2717", sinCuota: "\u2013" };
    const CLASE = { alDia: "ok", porVencer: "aviso", vencida: "mal", sinCuota: void 0 };
    partes.push(
      h(
        "div",
        { className: "tarjeta" },
        h("p", { className: "etiqueta" }, "LO QUE DEBES (SEG\xDAN LO QUE ANOTASTE)"),
        h("p", { className: "total-cuentas" }, formatearMonto(rd.total)),
        h("p", { className: "nota" }, [rd.vencidas ? `${rd.vencidas} vencida${rd.vencidas === 1 ? "" : "s"}` : "", rd.porVencer ? `${rd.porVencer} por vencer` : "", rd.alDia ? `${rd.alDia} al d\xEDa` : "", rd.sinCuota ? `${rd.sinCuota} sin cuota` : ""].filter(Boolean).join(" \xB7 ")),
        barras(
          d.deudas.map((u) => {
            const e = estadoDeuda(d, u, hoy);
            return { etiqueta: u.nombre, valor: u.saldoCentavos, detalle: `${SIMBOLO[e.estado]} ${e.texto}`, estado: CLASE[e.estado] };
          })
        )
      )
    );
  }
  for (const u of d.deudas) {
    const [tipoBanco, saldoTxt, cuotaTxt] = resumenDeuda(d, u);
    const e = estadoDeuda(d, u, hoy);
    partes.push(
      h(
        "div",
        { className: "tarjeta" },
        h("div", { className: "fila" }, h("strong", {}, u.nombre), h("span", {}, tipoBanco), h("span", {}, saldoTxt), h("span", {}, cuotaTxt), h("span", { className: `estado-texto ${e.estado === "alDia" ? "estado-ok" : e.estado === "porVencer" ? "estado-aviso" : e.estado === "vencida" ? "estado-mal" : ""}` }, `${e.estado === "alDia" ? "\u2713" : e.estado === "porVencer" ? "\u26A0" : e.estado === "vencida" ? "\u2717" : "\u2013"} ${e.texto}`)),
        h("div", { className: "botones" }, h("button", { type: "button", onclick: () => ir({ t: "deuda", editarId: u.id }) }, "Editar / actualizar saldo"))
      )
    );
  }
  partes.push(h("button", { type: "button", onclick: () => ir({ t: "deuda" }) }, "+ Agregar deuda"));
  const deNomina = prestamosDeNomina(d.fuentes);
  if (deNomina.length) {
    partes.push(
      h("p", { className: "etiqueta" }, "DESCONTADOS DE TU N\xD3MINA"),
      ...deNomina.map(
        (p) => h(
          "div",
          { className: "tarjeta" },
          h("div", { className: "fila" }, h("strong", {}, p.nombre), h("span", {}, `Se descuenta de ${p.fuente}: ${formatearMonto(p.montoCentavos)} al mes`), h("span", {}, "No hace falta pagarlo aparte: ya sale de tu sueldo."))
        )
      )
    );
  }
  partes.push(h("h2", {}, "Tarjetas"));
  const tarjetas = d.creditos.filter((c) => c.tipo === "tarjeta");
  const sinAsignarT = calcularPorPagarDe(d.movimientos, "tarjeta", null);
  for (const c of tarjetas) partes.push(tarjetaCard(d, c, hoy));
  if (sinAsignarT > 0) partes.push(sinAsignarCard("tarjeta", "Compras con tarjeta sin asignar", sinAsignarT));
  if (!tarjetas.length && sinAsignarT <= 0) partes.push(h("p", { className: "nota" }, "A\xFAn no registras tarjetas."));
  partes.push(h("button", { type: "button", onclick: () => ir({ t: "credito", tipo: "tarjeta" }) }, "+ Agregar tarjeta"));
  const avanzado = [];
  avanzado.push(h("h2", {}, "Fiado"));
  const fiados = d.creditos.filter((c) => c.tipo === "fiado");
  const sinAsignarF = calcularPorPagarDe(d.movimientos, "fiado", null);
  for (const c of fiados) avanzado.push(tarjetaCard(d, c, hoy));
  if (sinAsignarF > 0) avanzado.push(sinAsignarCard("fiado", "Fiado sin asignar", sinAsignarF));
  if (!fiados.length && sinAsignarF <= 0) avanzado.push(h("p", { className: "nota" }, "No tienes fiado registrado."));
  avanzado.push(h("button", { type: "button", onclick: () => ir({ t: "credito", tipo: "fiado" }) }, "+ Agregar persona (fiado)"));
  avanzado.push(h("h2", {}, "Apartados"));
  if (!d.apartados.length) avanzado.push(h("p", { className: "nota" }, "A\xFAn no tienes apartados."));
  for (const a of d.apartados) avanzado.push(apartadoCard(d, a));
  avanzado.push(h("button", { type: "button", onclick: () => ir({ t: "apartado" }) }, "+ Agregar apartado"));
  partes.push(h("details", { open: d.apartados.length > 0 || fiados.length > 0 || sinAsignarF > 0 }, h("summary", {}, "M\xE1s opciones: fiado y apartados"), ...avanzado));
  return h("main", {}, ...partes);
}
function tarjetaCard(d, c, hoy) {
  const porPagar = calcularPorPagarDe(d.movimientos, c.tipo, c.id);
  const detalles = [];
  if (c.tipo === "tarjeta") {
    detalles.push(
      h("span", {}, c.diaCorte ? `Fecha de corte: d\xEDa ${c.diaCorte} (pr\xF3xima: ${fechaLarga(siguienteFechaDelMes(c.diaCorte, hoy))})` : "Fecha de corte: sin anotar"),
      h("span", {}, c.diaPago ? `Fecha l\xEDmite de pago: d\xEDa ${c.diaPago} (pr\xF3xima: ${fechaLarga(siguienteFechaDelMes(c.diaPago, hoy))})` : "Fecha l\xEDmite de pago: sin anotar")
    );
  }
  return h(
    "div",
    { className: "tarjeta" },
    h("div", { className: "fila" }, h("strong", {}, c.nombre), ...detalles, h("span", {}, `${c.tipo === "tarjeta" ? "Compras nuevas por pagar" : "Por pagar"}: ${formatearMonto(porPagar)}`)),
    h(
      "div",
      { className: "botones" },
      porPagar > 0 && h("button", { type: "button", className: "primario", onclick: () => ir({ t: "pagarCredito", tipo: c.tipo, referencia: c.id }) }, "Pagar"),
      h("button", { type: "button", onclick: () => ir({ t: "credito", tipo: c.tipo, editarId: c.id }) }, "Editar")
    )
  );
}
function sinAsignarCard(tipo, titulo, monto) {
  return h(
    "div",
    { className: "tarjeta" },
    h("div", { className: "fila" }, h("strong", {}, titulo), h("span", {}, `Por pagar: ${formatearMonto(monto)}`)),
    h("div", { className: "botones" }, h("button", { type: "button", className: "primario", onclick: () => ir({ t: "pagarCredito", tipo, referencia: null }) }, "Pagar"))
  );
}
function apartadoCard(d, a) {
  const reserva = calcularReservaApartado(a, d.config.fechaLimite);
  const titulo = a.tipo === "negocio" ? "Dinero del negocio" : a.nombre ?? "Apartado";
  const tipoTxt = a.tipo === "anual" ? "Gasto anual" : a.tipo === "meta" ? "Meta" : "Negocio";
  const lineas = a.tipo === "negocio" ? [h("span", {}, `Apartado fijo: ${formatearMonto(a.monto)}`)] : [
    h("span", {}, `${tipoTxt}: ${formatearMonto(a.monto)} \xB7 ahorrado ${formatearMonto(a.ahorrado)}`),
    h("span", {}, `Aporte de este periodo: ${formatearMonto(calcularAporte(a))}${a.vence ? ` \xB7 vence ${fechaLarga(a.vence)}` : ""}`),
    h("span", {}, `Reservado ahora: ${formatearMonto(reserva)}`)
  ];
  return h(
    "div",
    { className: "tarjeta" },
    h("div", { className: "fila" }, h("strong", {}, titulo), ...lineas),
    h(
      "div",
      { className: "botones" },
      a.tipo === "anual" && h(
        "button",
        {
          type: "button",
          className: "primario",
          onclick: async () => {
            if (!await confirmar(`\xBFPagar ${titulo}?`, `Se pagan ${formatearMonto(a.monto)}: baja tu dinero y se quita su reserva.`, "Pagar", false)) return;
            conCuenta(d, "Pagar desde", async (cuentaId) => {
              try {
                if (await aplicar(pagarApartadoAnual(d, a.id, { idMovimiento: nuevoId(), fecha: fechaLocal(), cuentaId }), `Pagado: ${titulo}.`)) ir({ t: "pagos" });
              } catch (ex) {
                mostrarError(mensajeError(ex));
              }
            });
          }
        },
        "Pagar"
      ),
      h("button", { type: "button", onclick: () => ir({ t: "apartado", editarId: a.id }) }, "Editar")
    )
  );
}
function pantallaPendiente(d, editarId) {
  const actual = editarId ? d.pendientes.find((p) => p.id === editarId && !p.pagadoEn) : void 0;
  if (editarId && !actual) return pantallaPagos(d);
  const err = h("p", { role: "alert", className: "error" });
  const nombre = h("input", { type: "text", autocomplete: "off", value: actual?.nombre ?? "" });
  const monto = campoMonto(actual ? pesosATexto(actual.montoCentavos) : "");
  const vence = h("input", { type: "date", value: actual?.vence ?? sumarDias(fechaLocal(), 7) });
  const clase = seleccion(CLASES2, actual?.clase ?? "consumo");
  const rep = seleccion(REPETICIONES2, actual?.repeticion ?? "");
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const m = parsearMonto(monto.value);
        if (m === null) return void (err.textContent = "Escribe un monto mayor que cero.");
        if (!vence.value) return void (err.textContent = "Elige la fecha.");
        const datos = {
          nombre: nombre.value,
          montoCentavos: m,
          vence: vence.value,
          clase: clase.value,
          repeticion: rep.value || void 0
        };
        try {
          const nuevo = actual ? editarPendiente(d, actual.id, datos) : agregarPendiente(d, { id: nuevoId(), ...datos });
          if (await aplicar(nuevo, actual ? "Pago corregido." : "Pago agregado.")) ir({ t: "pagos" });
        } catch (ex) {
          err.textContent = mensajeError(ex);
        }
      }
    },
    campo("Nombre", nombre, "Por ejemplo: Luz, Renta."),
    campo("Monto", conSigno(monto)),
    campo("Fecha en que vence", vence),
    campo("Tipo de pago", clase),
    campo("Repetir", rep),
    err,
    h("button", { type: "submit", className: "primario" }, "Guardar"),
    volver(),
    actual && h(
      "button",
      {
        type: "button",
        className: "peligro",
        onclick: async () => {
          try {
            if (await aplicar(borrarPendiente(d, actual.id), "Pago borrado.")) ir({ t: "pagos" });
          } catch (ex) {
            err.textContent = mensajeError(ex);
          }
        }
      },
      "Borrar pago"
    )
  );
  return h("main", {}, encabezado(actual ? "Editar pago pendiente" : "Pago pendiente", { t: "pagos" }), form);
}
function pantallaPagarPendiente(d, id) {
  const p = d.pendientes.find((x) => x.id === id && !x.pagadoEn);
  if (!p) return pantallaPagos(d);
  const hoy = fechaLocal();
  const err = h("p", { role: "alert", className: "error" });
  const grupos = [
    ...d.creditos.filter((c) => c.tipo === "tarjeta").map((c) => ({ valor: c.id, texto: c.nombre, pend: calcularPorPagarDe(d.movimientos, "tarjeta", c.id) })),
    { valor: "", texto: "Sin asignar", pend: calcularPorPagarDe(d.movimientos, "tarjeta", null) }
  ].filter((g) => g.pend > 0);
  const sel = seleccion(grupos.map((g) => ({ valor: g.valor, texto: `${g.texto} (por pagar ${formatearMonto(g.pend)})` })));
  const monto = campoMonto();
  const cuenta = selectorCuenta(d);
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const nuevas = montoOCero(monto.value);
        if (nuevas === null) return void (err.textContent = "El monto no es v\xE1lido.");
        const sigId = p.repeticion ? nuevoId() : void 0;
        try {
          const nuevo = nuevas > 0 ? pagarMixto(d, {
            pendienteId: p.id,
            hoy,
            idSiguiente: sigId,
            pago: { id: nuevoId(), montoCentavos: nuevas, fecha: hoy, medio: "tarjeta", referencia: sel.value || void 0, cuentaId: cuenta.valor() }
          }) : marcarPagado(d, p.id, hoy, sigId, cuenta.valor());
          if (await aplicar(nuevo, `Pagado: ${p.nombre}.`)) ir({ t: "pagos" });
        } catch (ex) {
          err.textContent = mensajeError(ex);
        }
      }
    },
    h("p", { className: "tarjeta" }, `${p.nombre}: ${formatearMonto(p.montoCentavos)}. Es deuda anterior: no cuenta como gasto nuevo.`),
    cuenta.el,
    grupos.length ? h("div", {}, campo("\xBFPagaste tambi\xE9n compras nuevas de una tarjeta? \xBFCu\xE1l?", sel), campo("Monto de compras nuevas (opcional)", conSigno(monto))) : h("p", { className: "nota" }, "No tienes compras nuevas con tarjeta por pagar."),
    err,
    h("button", { type: "submit", className: "primario" }, "Marcar pagado"),
    volver()
  );
  return h("main", {}, encabezado("Marcar pagado", { t: "pagos" }), form);
}
function pantallaCredito(d, tipo, editarId) {
  const actual = editarId ? d.creditos.find((c) => c.id === editarId) : void 0;
  if (editarId && !actual) return pantallaPagos(d);
  const err = h("p", { role: "alert", className: "error" });
  const nombre = h("input", { type: "text", autocomplete: "off", value: actual?.nombre ?? "" });
  const corte = h("input", { type: "text", inputMode: "numeric", value: actual?.diaCorte ? String(actual.diaCorte) : "" });
  const pago = h("input", { type: "text", inputMode: "numeric", value: actual?.diaPago ? String(actual.diaPago) : "" });
  const dia = (t) => t.trim() === "" ? void 0 : Number(t.trim());
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const cambios = { nombre: nombre.value, ...tipo === "tarjeta" ? { diaCorte: dia(corte.value), diaPago: dia(pago.value) } : {} };
        try {
          const nuevo = actual ? editarCredito(d, actual.id, cambios) : agregarCredito(d, { id: nuevoId(), tipo, ...cambios });
          if (await aplicar(nuevo, "Guardado.")) ir({ t: "pagos" });
        } catch (ex) {
          err.textContent = mensajeError(ex, "Revisa los datos.");
        }
      }
    },
    campo(tipo === "tarjeta" ? "Nombre de la tarjeta" : "\xBFA qui\xE9n le debes?", nombre),
    tipo === "tarjeta" && campo("D\xEDa de corte (1 a 31)", corte, "Es cuando la tarjeta cierra sus compras. No es lo mismo que el pago."),
    tipo === "tarjeta" && campo("D\xEDa l\xEDmite de pago (1 a 31)", pago, "Es hasta cu\xE1ndo debes pagar para no tener recargos."),
    err,
    h("button", { type: "submit", className: "primario" }, "Guardar"),
    volver(),
    actual && h(
      "button",
      {
        type: "button",
        className: "peligro",
        onclick: async () => {
          try {
            if (await aplicar(borrarCredito(d, actual.id), "Borrado.")) ir({ t: "pagos" });
          } catch (ex) {
            err.textContent = mensajeError(ex);
          }
        }
      },
      tipo === "tarjeta" ? "Borrar tarjeta" : "Borrar persona"
    )
  );
  const titulo = (actual ? "Editar " : "") + (tipo === "tarjeta" ? "tarjeta" : "fiado");
  return h("main", {}, encabezado(titulo, { t: "pagos" }), form);
}
function pantallaPagarCredito(d, tipo, referencia) {
  const hoy = fechaLocal();
  const c = referencia ? d.creditos.find((x) => x.id === referencia) : void 0;
  const reservado = calcularPorPagarDe(d.movimientos, tipo, referencia);
  if (reservado <= 0) return pantallaPagos(d);
  const err = h("p", { role: "alert", className: "error" });
  const monto = campoMonto(pesosATexto(reservado));
  const cuenta = selectorCuenta(d);
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const m = parsearMonto(monto.value);
        if (m === null) return void (err.textContent = "Escribe un monto mayor que cero.");
        try {
          const nuevo = pagarCredito(d, { id: nuevoId(), montoCentavos: m, fecha: hoy, medio: tipo, referencia: referencia ?? void 0, cuentaId: cuenta.valor() });
          if (await aplicar(nuevo, "Pago registrado.")) ir({ t: "pagos" });
        } catch (ex) {
          err.textContent = mensajeError(ex);
        }
      }
    },
    h("p", { className: "tarjeta" }, `Por pagar de compras nuevas: ${formatearMonto(reservado)}. Pagarlo baja tu dinero, pero no es un gasto nuevo. Para pagar una deuda anterior, m\xE1rcala en Pendientes.`),
    campo("Monto a pagar", conSigno(monto)),
    cuenta.el,
    err,
    h("button", { type: "submit", className: "primario" }, "Registrar pago"),
    volver()
  );
  return h("main", {}, encabezado(`Pagar ${c?.nombre ?? (tipo === "tarjeta" ? "tarjeta" : "fiado")}`, { t: "pagos" }), form);
}
function pantallaApartado(d, editarId, nuevoTipo) {
  const actual = editarId ? d.apartados.find((a) => a.id === editarId) : void 0;
  if (editarId && !actual) return pantallaPagos(d);
  const err = h("p", { role: "alert", className: "error" });
  const hayNegocio = d.apartados.some((a) => a.tipo === "negocio");
  const tipos = [
    { valor: "anual", texto: "Gasto anual (seguro, matr\xEDcula\u2026)" },
    { valor: "meta", texto: "Meta de ahorro" },
    ...hayNegocio ? [] : [{ valor: "negocio", texto: "Dinero del negocio" }]
  ];
  const tipo = seleccion(tipos, actual?.tipo ?? nuevoTipo ?? "anual");
  const alTerminar = () => (actual?.tipo ?? tipo.value) === "meta" ? { t: "metas" } : { t: "pagos" };
  const foto = campoFoto("Foto de tu meta (opcional)", actual?.imagen);
  const frase2 = h("input", { type: "text", autocomplete: "off", maxLength: 80, value: actual?.frase ?? "" });
  let recordatorio2 = actual?.recordatorio ?? "semanal";
  const frecuencia = baldosasElegir(
    Object.keys(TEXTO_RECORDATORIO).map((k) => ({ clave: k, texto: TEXTO_RECORDATORIO[k] })),
    recordatorio2,
    (c) => recordatorio2 = c,
    "\xBFCada cu\xE1nto quieres que te lo recuerde?"
  );
  const nombre = h("input", { type: "text", autocomplete: "off", value: actual?.nombre ?? "" });
  const monto = campoMonto(actual ? pesosATexto(actual.monto) : "");
  const ahorrado = campoMonto(actual && actual.ahorrado ? pesosATexto(actual.ahorrado) : "");
  const restantes = h("input", { type: "text", inputMode: "numeric", value: actual?.aportesRestantes !== void 0 ? String(actual.aportesRestantes) : "" });
  const vence = h("input", { type: "date", value: actual?.vence ?? "" });
  const campos = h("div", {});
  const tipoActual = () => actual?.tipo ?? tipo.value;
  const pintar3 = () => {
    const t = tipoActual();
    campos.replaceChildren();
    if (t === "negocio") {
      campos.append(campo("Monto que apartas para el negocio", conSigno(monto), "Es un monto fijo que t\xFA decides y puedes cambiar cuando quieras."));
      return;
    }
    campos.append(
      campo("Nombre", nombre),
      campo(t === "anual" ? "Monto total del gasto" : "Meta a juntar", conSigno(monto)),
      campo("Ya ahorrado", conSigno(ahorrado), "D\xE9jalo vac\xEDo si empiezas de cero."),
      campo("Aportes que faltan, contando este periodo", restantes, "Ejemplo: si lo pagas en 6 periodos, escribe 6.")
    );
    if (t === "anual") campos.append(campo("Fecha en que vence", vence));
    if (t === "meta") {
      campos.append(
        foto.el,
        campo("Tu frase (opcional)", frase2, "Algo que te motive. Ejemplo: Cada peso me acerca al viaje."),
        h("p", { className: "etiqueta" }, "RECORDATORIO"),
        frecuencia.el,
        h("p", { className: "nota" }, "Te lo mostramos en Hoy cuando abres la app. No env\xEDa notificaciones con la app cerrada.")
      );
    }
  };
  tipo.addEventListener("change", pintar3);
  pintar3();
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const t = tipoActual();
        const m = parsearMonto(monto.value);
        if (m === null) return void (err.textContent = "Escribe un monto mayor que cero.");
        const ah = t === "negocio" ? 0 : montoOCero(ahorrado.value);
        if (ah === null) return void (err.textContent = "Lo ahorrado no es v\xE1lido.");
        const rest = restantes.value.trim() === "" ? void 0 : Number(restantes.value.trim());
        if (t !== "negocio" && rest !== void 0 && (!Number.isInteger(rest) || rest < 0)) {
          return void (err.textContent = "Los aportes que faltan deben ser un n\xFAmero entero.");
        }
        if (t === "anual" && !vence.value) return void (err.textContent = "Elige la fecha en que vence.");
        const base = {
          nombre: t === "negocio" ? "Negocio" : nombre.value,
          monto: m,
          ahorrado: ah,
          aportesRestantes: t === "negocio" ? void 0 : rest,
          vence: t === "anual" ? vence.value : void 0,
          ...t === "meta" ? { imagen: foto.valor(), frase: frase2.value.trim() || void 0, recordatorio: recordatorio2, ultimoRecordatorio: actual?.ultimoRecordatorio ?? fechaLocal() } : {}
        };
        try {
          const nuevo = actual ? editarApartado(d, actual.id, base) : agregarApartado(d, { id: nuevoId(), tipo: t, ...base });
          if (await aplicar(nuevo, t === "meta" ? "Meta guardada." : "Apartado guardado.")) ir(alTerminar());
        } catch (ex) {
          err.textContent = mensajeError(ex);
        }
      }
    },
    actual ? h("p", { className: "nota" }, `Tipo: ${actual.tipo === "anual" ? "gasto anual" : actual.tipo === "meta" ? "meta" : "negocio"}`) : nuevoTipo ? null : campo("Tipo de apartado", tipo),
    campos,
    err,
    h("button", { type: "submit", className: "primario" }, "Guardar"),
    volver(),
    actual && h(
      "button",
      {
        type: "button",
        className: "peligro",
        onclick: async () => {
          if (!await confirmar("\xBFBorrar este apartado?", "Su dinero reservado pasa a tu libre.", "Borrar apartado")) return;
          try {
            if (await aplicar(borrarApartado(d, actual.id), "Apartado borrado.")) ir(alTerminar());
          } catch (ex) {
            err.textContent = mensajeError(ex);
          }
        }
      },
      "Borrar apartado"
    )
  );
  return h("main", {}, encabezado(actual ? actual.tipo === "meta" ? "Editar meta" : "Editar apartado" : nuevoTipo === "meta" ? "Nueva meta" : "Apartado", alTerminar()), form);
}

// src/ui/recibir.ts
var TIPOS = [
  { clave: "ingreso", texto: "Ingreso", sub: "Sueldo, trabajo, ventas" },
  { clave: "reembolso", texto: "Reembolso", sub: "Te devuelven algo que pagaste" },
  { clave: "san", texto: "Dinero de un san", sub: "Te toca cobrar el san" },
  { clave: "prestado", texto: "Prestado", sub: "Alguien te presta dinero" }
];
function pantallaRecibir(d0) {
  const D = () => app.datos ?? d0;
  const d = d0;
  const hoy = fechaLocal();
  let monto = "";
  let tipo = "ingreso";
  let fuenteId;
  let cuentaId = cuentaPorDefecto(d.cuentas)?.id ?? "";
  const err = h("p", { role: "alert", className: "error" });
  const zona = h("div", {});
  const extra = h("div", {});
  const nombreCuenta = (id) => D().cuentas.find((c) => c.id === id)?.nombre ?? "";
  const nombre = h("input", { type: "text", autocomplete: "off" });
  const cuando = h("input", { type: "date", value: sumarDias(hoy, 14), min: hoy });
  const montoDev = campoMonto();
  const pintar3 = () => {
    const m = parsearMonto(limpiarMonto(monto));
    poner(
      zona,
      campoToque("Monto", m ? formatearMonto(m) : void 0, pedirMonto, { activo: !monto, vacio: "Escribir monto" }),
      campoToque(
        "Tipo",
        TIPOS.find((t) => t.clave === tipo)?.texto,
        () => elegirOpcion({ titulo: "Tipo", opciones: TIPOS, seleccionada: tipo, alElegir: (c) => (tipo = c, fuenteId = void 0, pintar3()) })
      ),
      tipo === "ingreso" ? campoToque("Fuente", D().fuentes.find((f) => f.id === fuenteId)?.nombre, pedirFuente, { vacio: "Sin fuente (opcional)" }) : null,
      campoToque(
        "Entra en",
        nombreCuenta(cuentaId),
        () => elegirOpcion({ titulo: "Entra en", opciones: D().cuentas.map((c) => ({ clave: c.id, texto: c.nombre, sub: c.banco === c.nombre ? void 0 : c.banco })), seleccionada: cuentaId, alElegir: (c) => (cuentaId = c, pintar3()), agregar: { texto: "Agregar forma de pago", alPulsar: () => abrirAsistenteFormaPago({ soloCuentas: true, alTerminar: (p) => (p.tipo === "cuenta" && (cuentaId = p.cuentaId), pintar3()) }) } })
      )
    );
    extra.replaceChildren();
    if (tipo === "prestado") {
      extra.append(
        h("p", { className: "tarjeta" }, "Lo prestado se reserva para devolverlo: queda como pago pendiente."),
        campo("\xBFA qui\xE9n o c\xF3mo se devolver\xE1?", nombre),
        campo("\xBFCu\xE1ndo se devolver\xE1?", cuando),
        campo("Monto a devolver (si es distinto)", conSigno(montoDev))
      );
    } else if (tipo === "san") {
      extra.append(
        h("p", { className: "tarjeta" }, "Si tienes que seguir aportando al san, an\xF3talo aqu\xED. Si no, d\xE9jalo vac\xEDo."),
        campo("Aporte pendiente (nombre)", nombre),
        campo("\xBFCu\xE1ndo toca?", cuando),
        campo("Monto del aporte", conSigno(montoDev))
      );
    }
  };
  function pedirMonto() {
    abrirTeclado({ titulo: "Monto", valor: monto, alAceptar: (t) => (monto = t, pintar3()) });
  }
  function pedirFuente() {
    const fuentes = D().fuentes;
    elegirOpcion({
      titulo: "Fuente de ingreso",
      opciones: [{ clave: "", texto: "Sin fuente" }, ...fuentes.map((f) => ({ clave: f.id, texto: f.nombre, sub: f.montoMensualCentavos ? `${formatearMonto(f.montoMensualCentavos)} al mes` : f.montoCentavos ? formatearMonto(f.montoCentavos) : void 0 }))],
      seleccionada: fuenteId ?? "",
      alElegir: (c) => {
        fuenteId = c || void 0;
        const f = fuentes.find((x) => x.id === fuenteId);
        const m = f ? montoDelCobro(f, siguienteCobro(f, hoy) ?? hoy) : void 0;
        if (m && !monto) monto = pesosATexto(m);
        pintar3();
      },
      agregar: {
        texto: "Otro ingreso (escribir nombre)",
        alPulsar: () => pedirTexto({
          titulo: "Otro ingreso",
          etiqueta: "\xBFC\xF3mo se llama? Por ejemplo: asesor\xEDa",
          boton: "Agregar",
          alAceptar: (t) => {
            try {
              const id = nuevoId();
              const nuevo = agregarOtroIngreso(D(), id, t);
              fuenteId = id;
              void aplicar(nuevo).then(() => pintar3());
            } catch (ex) {
              return mensajeError(ex);
            }
          }
        })
      }
    });
  }
  const sugerida = fechaLimiteSugerida(d.fuentes, hoy);
  const si = h("input", { type: "radio", name: "periodo", value: "si" });
  const no = h("input", { type: "radio", name: "periodo", value: "no", checked: true });
  const fechaPeriodo = h("input", { type: "date", value: sugerida ?? sumarDias(hoy, 14), min: hoy });
  const periodoExtra = h("div", {});
  const boton = h("button", { type: "submit", className: "primario" }, "Guardar");
  const pintarPeriodo = () => {
    periodoExtra.replaceChildren();
    boton.textContent = si.checked ? "Confirmar nuevo periodo y guardar" : "Guardar";
    if (si.checked) {
      periodoExtra.append(
        campo("Nueva fecha l\xEDmite", fechaPeriodo, sugerida ? "Sugerida seg\xFAn tu pr\xF3ximo cobro." : void 0),
        h("p", { className: "tarjeta" }, 'Al empezar un nuevo periodo, lo reservado en tus apartados pasa a "ahorrado" y se calculan los aportes nuevos. No cambia tu dinero.')
      );
    }
  };
  si.addEventListener("change", pintarPeriodo);
  no.addEventListener("change", pintarPeriodo);
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const m = parsearMonto(limpiarMonto(monto));
        if (m === null) return void (err.textContent = "Escribe un monto mayor que cero.");
        let dev;
        if (tipo === "prestado" || tipo === "san" && nombre.value.trim()) {
          const md = montoDev.value.trim() ? parsearMonto(montoDev.value) : void 0;
          if (md === null) return void (err.textContent = "El monto a devolver no es v\xE1lido.");
          if (!cuando.value) return void (err.textContent = "Elige la fecha.");
          dev = { idPendiente: nuevoId(), nombre: nombre.value, vence: cuando.value, montoCentavos: md };
        }
        try {
          const nuevo = recibirDinero(D(), {
            id: nuevoId(),
            tipo,
            montoCentavos: m,
            fecha: hoy,
            hoy,
            cuentaId,
            fuenteId,
            devolucion: dev,
            nuevoPeriodoFecha: si.checked ? fechaPeriodo.value : void 0
          });
          const lejos = dev && tipo === "prestado" && dev.vence > nuevo.config.fechaLimite;
          const msg = lejos ? "Guardado. Aviso: se devuelve despu\xE9s de tu fecha l\xEDmite." : si.checked ? "Nuevo periodo iniciado." : "Dinero registrado.";
          if (await aplicar(nuevo, msg)) ir({ t: "hoy" });
        } catch (ex) {
          err.textContent = mensajeError(ex, "No se pudo guardar.");
        }
      }
    },
    zona,
    extra,
    h("fieldset", {}, h("legend", {}, "\xBFEmpieza un nuevo periodo?"), h("label", { className: "radio" }, si, "S\xED"), h("label", { className: "radio" }, no, "No")),
    periodoExtra,
    err,
    boton,
    h("button", { type: "button", onclick: () => ir({ t: "hoy" }) }, "Cancelar")
  );
  pintar3();
  alLlegar(pedirMonto);
  return h("main", {}, encabezado("Recib\xED dinero", { t: "hoy" }), pestanasDeEntrada("recibir"), form);
}

// src/ui/resumen.ts
var MESES2 = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
var modo = "semana";
var filtro = "todos";
function tabla(p, mes) {
  const titulo = mes ? `${MESES2[Number(p.clave.slice(5)) - 1]} ${p.clave.slice(0, 4)}` : `Semana del ${fechaLarga(p.clave)}`;
  const cats = Object.entries(p.gastos).sort((a, b) => b[1] - a[1]);
  const mayor = Math.max(1, ...cats.map(([, v]) => v));
  const filaCat = (n, v) => h(
    "tr",
    {},
    h("th", { scope: "row" }, n, h("div", { className: "barra", "aria-hidden": "true" }, h("div", { style: `width:${Math.max(3, Math.round(v / mayor * 100))}%` }))),
    h("td", {}, formatearMonto(v))
  );
  const filasSub = (c) => Object.entries(p.subgastos[c] ?? {}).sort((a, b) => b[1] - a[1]).map(([sub2, v]) => h("tr", { className: "sub" }, h("th", { scope: "row" }, `   \u21B3 ${sub2}`), h("td", {}, formatearMonto(v))));
  const fila = (n, v, fuerte = false) => h("tr", {}, h("th", { scope: "row" }, fuerte ? h("strong", {}, n) : n), h("td", {}, fuerte ? h("strong", {}, formatearMonto(v)) : formatearMonto(v)));
  return h(
    "table",
    { className: "resumen" },
    h("caption", {}, titulo),
    h(
      "tbody",
      {},
      ...cats.flatMap(([c, v]) => [filaCat(c, v), ...filasSub(c)]),
      fila("Total de gastos", p.totalGastos, true),
      p.ingresos ? fila("Ingresos", p.ingresos) : null,
      p.reembolsos ? fila("Reembolsos (aparte)", p.reembolsos) : null
    )
  );
}
function pantallaResumen(d, repintar) {
  const r = resumen(d, filtro === "todos" ? void 0 : filtro);
  const lista2 = (modo === "semana" ? r.semanas : r.meses).slice(0, 8);
  const pestana = (m, t) => h("button", { type: "button", className: "chip" + (modo === m ? " activo" : ""), "aria-pressed": String(modo === m), onclick: () => (modo = m, repintar()) }, modo === m ? `\u2713 ${t}` : t);
  return h(
    "main",
    {},
    encabezado("Resumen", { t: "mas" }),
    h("div", { className: "opciones" }, pestana("semana", "Por semana"), pestana("mes", "Por mes")),
    d.config.usarPareja ? h(
      "div",
      { className: "segmentos", role: "group", "aria-label": "Qu\xE9 gastos ver" },
      ...["todos", "personal", "pareja"].map(
        (f) => h("button", { type: "button", className: filtro === f ? "activo" : "", "aria-pressed": String(filtro === f), onclick: () => (filtro = f, repintar()) }, f === "todos" ? "Todos" : f === "personal" ? "Personal" : "De pareja")
      )
    ) : null,
    lista2.length ? h("div", {}, ...lista2.map((p) => tabla(p, modo === "mes"))) : h("p", { className: "nota" }, "Todav\xEDa no hay gastos que resumir."),
    h("p", { className: "nota" }, '"Sin clasificar" es la diferencia al ponerte al d\xEDa. Los pagos de tarjeta o fiado no se cuentan otra vez como gasto.')
  );
}

// src/ui/transferir.ts
function pantallaTransferir(d) {
  if (d.cuentas.length < 2) {
    return h(
      "main",
      {},
      encabezado("Transferir", { t: "cuentas" }),
      h("p", { className: "tarjeta" }, "Para transferir necesitas al menos dos cuentas. Agrega otra forma de pago."),
      h("button", { type: "button", className: "primario", onclick: () => abrirAsistenteFormaPago({ soloCuentas: true, alTerminar: () => ir({ t: "transferir" }) }) }, "+ Agregar forma de pago")
    );
  }
  const saldos = calcularSaldosPorCuenta(d);
  let monto = "";
  let desde = d.cuentas[0].id;
  let hacia = d.cuentas[1].id;
  const nombre = (id) => d.cuentas.find((c) => c.id === id)?.nombre ?? "";
  const fecha2 = h("input", { type: "date", value: fechaLocal() });
  const err = h("p", { role: "alert", className: "error" });
  const zona = h("div", {});
  const opciones = d.cuentas.map((c) => ({ clave: c.id, texto: c.nombre, sub: formatearMonto(saldos.get(c.id) ?? 0) }));
  const pintar3 = () => zona.replaceChildren(
    campoToque("Monto", parsearMonto(limpiarMonto(monto)) ? formatearMonto(parsearMonto(limpiarMonto(monto))) : void 0, pedirMonto, { activo: !monto, vacio: "Escribir monto" }),
    campoToque("Desde", nombre(desde), () => elegirOpcion({ titulo: "Desde", opciones, seleccionada: desde, alElegir: (c) => (desde = c, pintar3()) })),
    campoToque("Hacia", nombre(hacia), () => elegirOpcion({ titulo: "Hacia", opciones, seleccionada: hacia, alElegir: (c) => (hacia = c, pintar3()) }))
  );
  function pedirMonto() {
    abrirTeclado({ titulo: "Monto", valor: monto, alAceptar: (t) => (monto = t, pintar3()) });
  }
  const form = h(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const m = parsearMonto(limpiarMonto(monto));
        if (m === null) return void (err.textContent = "Escribe un monto mayor que cero.");
        try {
          if (await aplicar(transferir(d, { id: nuevoId(), montoCentavos: m, fecha: fecha2.value, desdeId: desde, haciaId: hacia }), "Transferencia guardada.")) ir({ t: "cuentas" });
        } catch (ex) {
          err.textContent = mensajeError(ex);
        }
      }
    },
    zona,
    campo("Fecha", fecha2),
    h("p", { className: "nota" }, "Mover dinero entre tus cuentas no cuenta como gasto ni como ingreso, y no cambia tu libre."),
    err,
    h("button", { type: "submit", className: "primario" }, "Guardar"),
    h("button", { type: "button", onclick: () => ir({ t: "cuentas" }) }, "Cancelar")
  );
  pintar3();
  alLlegar(pedirMonto);
  return h("main", {}, encabezado("Transferir", { t: "cuentas" }), form);
}

// src/app.ts
var raiz = document.getElementById("app");
function seccionDe(v) {
  switch (v.t) {
    case "cuentas":
    case "cuenta":
    case "transferir":
      return "cuentas";
    case "pagos":
    case "pendiente":
    case "pagarPendiente":
    case "credito":
    case "pagarCredito":
    case "apartado":
    case "deuda":
      return "pagos";
    case "mas":
    case "metas":
    case "resumen":
    case "ingresos":
    case "fuente":
    case "categorias":
    case "ajustes":
      return "mas";
    default:
      return "hoy";
  }
}
function navegacion() {
  const actual = seccionDe(app.vista);
  const boton = (texto2, s, ico) => h(
    "button",
    { type: "button", className: actual === s ? "activo" : "", "aria-current": actual === s ? "page" : void 0, onclick: () => ir({ t: s }) },
    icono(ico),
    h("span", {}, texto2)
  );
  return h("nav", { "aria-label": "Secciones" }, boton("Hoy", "hoy", "hoy"), boton("Cuentas", "cuentas", "cuentas"), boton("Pagos", "pagos", "pagos"), boton("M\xE1s", "mas", "mas"));
}
function pantalla(v) {
  const d = app.datos;
  switch (v.t) {
    case "gasto":
      return pantallaGasto(d, v.editarId);
    case "recibir":
      return pantallaRecibir(d);
    case "transferir":
      return pantallaTransferir(d);
    case "dia":
      return pantallaDia(d);
    case "movimientos":
      return pantallaMovimientos(d, v.mes);
    case "movimiento":
      return pantallaMovimiento(d, v.id, v.origen);
    case "cuentas":
      return pantallaCuentas(d);
    case "cuenta":
      return pantallaCuenta(d, v.editarId);
    case "pagos":
      return pantallaPagos(d);
    case "pendiente":
      return pantallaPendiente(d, v.editarId);
    case "pagarPendiente":
      return pantallaPagarPendiente(d, v.id);
    case "credito":
      return pantallaCredito(d, v.tipo, v.editarId);
    case "pagarCredito":
      return pantallaPagarCredito(d, v.tipo, v.referencia);
    case "apartado":
      return pantallaApartado(d, v.editarId, v.nuevoTipo);
    case "metas":
      return pantallaMetas(d);
    case "deuda":
      return pantallaDeuda(d, v.editarId);
    case "mas":
      return pantallaMas();
    case "resumen":
      return pantallaResumen(d, render);
    case "ingresos":
      return pantallaIngresos(d);
    case "fuente":
      return pantallaFuente(d, v.editarId);
    case "categorias":
      return pantallaCategorias(d);
    case "ajustes":
      return pantallaAjustes(d);
    default:
      return pantallaHoy(d);
  }
}
function pintar2() {
  if (estado.bloqueada && hayPin()) {
    document.querySelectorAll(".fondo-hoja").forEach((e) => e.remove());
    document.body.style.overflow = "";
    raiz.replaceChildren(pantallaBloqueo(render));
    return;
  }
  const d = app.datos;
  if (!d || d.config.inicioCompleto === false) {
    raiz.replaceChildren(pantallaInicio());
    return;
  }
  const v = app.vista;
  raiz.replaceChildren(pantalla(v), navegacion());
  if (v.t === "hoy" || v.t === "movimientos") raiz.append(botonFlotante());
  if (app.aviso) {
    raiz.append(
      h(
        "div",
        { className: "aviso", role: "status" },
        h("span", {}, app.aviso.texto),
        app.aviso.previo && h("button", { type: "button", onclick: () => void deshacer() }, "Deshacer"),
        app.aviso.accion && h("button", { type: "button", onclick: app.aviso.accion.alPulsar }, app.aviso.accion.texto)
      )
    );
  }
}
function prepararSinConexion() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  const habiaVersion = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (habiaVersion) mostrarAviso("Hay una versi\xF3n nueva de la app.", null, { texto: "Actualizar", alPulsar: () => location.reload() });
  });
  navigator.serviceWorker.register("sw.js").catch(() => {
  });
  void navigator.storage?.persist?.();
}
async function iniciar() {
  aplicarTamanoLetra(leerTamanoLetra());
  registrarPintar(pintar2);
  prepararSinConexion();
  try {
    app.datos = await cargar();
  } catch {
    raiz.replaceChildren(h("main", {}, h("p", { role: "alert", className: "error" }, "No se pudo abrir el almacenamiento del navegador.")));
    return;
  }
  render();
}
var salioEn = 0;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") salioEn = Date.now();
  else if (hayPin() && salioEn && Date.now() - salioEn > SEGUNDOS_PARA_BLOQUEAR * 1e3) {
    estado.bloqueada = true;
    render();
  }
});
void iniciar();
