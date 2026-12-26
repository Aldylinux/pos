import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getDatabase, ref as dbRef, onValue, set, get, update, push, remove } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyAp6jTYjesCK55QFi-fk-T-f5ENBAbp5iY",
  authDomain: "premium-pos-5257d.firebaseapp.com",
  projectId: "premium-pos-5257d",
  storageBucket: "premium-pos-5257d.firebasestorage.app",
  messagingSenderId: "1986300916",
  appId: "1:1986300916:web:1f8401a9910a5bff3a47a1"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

const connectedRef = dbRef(db, ".info/connected");
onValue(connectedRef, (snap) => {
  if (typeof window.setNetworkBadge === 'function') window.setNetworkBadge(snap.val() === true);
});

let currentUID = null;
let initialLoad = true;
let historialGlobal = [];
let movimientosCaja = [];
let cierresCaja = {};
let aperturasCaja = {};
let inventarioBase = {};
let detalleProductosPeriodo = [];
let resumenVentasPeriodo = { totalVendido: 0, totalCosto: 0, totalGanancia: 0 };
let miGrafica = null;
let cierreCalculadoActual = null;
let fechaMovimientoForzada = null;
let nuevoLogoBase64 = null;

function obtenerFechaLocalYYYYMMDD(fechaInput = new Date()) {
  const d = fechaInput instanceof Date ? fechaInput : new Date(fechaInput);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function leerNumeroInput(id) {
  const el = document.getElementById(id);
  if (!el) return 0;
  return Number(String(el.value).replace(/\D/g, '')) || 0;
}

setPersistence(auth, browserLocalPersistence).then(() => {
  onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUID = user.uid;
      initialLoad = false;
      const correoUsuarioSpan = document.getElementById('global-correo-usuario');
      if (correoUsuarioSpan) correoUsuarioSpan.textContent = user.email;
      cargarDatosCompletos();
    } else {
      if (!initialLoad) window.location.replace('/');
      else setTimeout(() => { if (!auth.currentUser) window.location.replace('/'); }, 1000);
    }
  });
}).catch(console.error);

// ==============================================================
// CARGA DE DATOS EN TIEMPO REAL
// ==============================================================
function cargarDatosCompletos() {
  onValue(dbRef(db, `negocios/${currentUID}/perfil`), (snapshot) => {
    if (snapshot.exists()) {
      const perfil = snapshot.val();
      const tituloHeader = document.getElementById('global-nombre-negocio');
      if (tituloHeader) tituloHeader.textContent = perfil.nombre_comercial;
      
      const usuarioHeader = document.getElementById('global-nombre-usuario');
      if (usuarioHeader) {
        if (perfil.nombre_comercial && perfil.nombre_comercial.includes("TecnoAldy")) usuarioHeader.textContent = "Aldibier Rivera";
        else if (perfil.nombre_comercial && perfil.nombre_comercial.includes("Cell Shopping")) usuarioHeader.textContent = "Giovanny Ortegon";
        else usuarioHeader.textContent = perfil.propietario || "Usuario";
      }
      
      document.getElementById('ajustes-nombre').value = perfil.nombre_comercial || "";
      document.getElementById('ajustes-nit').value = perfil.documento || "";
      document.getElementById('ajustes-propietario').value = perfil.propietario || "";
      document.getElementById('ajustes-telefono').value = perfil.telefono || "";
      document.getElementById('ajustes-direccion').value = perfil.direccion || "";
      
      if (perfil.logo) {
        const hdLogo = document.getElementById('header-logo-img');
        const sdLogo = document.getElementById('sidebar-logo-img');
        if (hdLogo) hdLogo.src = perfil.logo;
        if (sdLogo) sdLogo.src = perfil.logo;
        const preview = document.getElementById('ajustes-logo-preview');
        if (preview) { preview.src = perfil.logo; preview.style.display = 'block'; }
        const logoIcon = document.getElementById('ajustes-logo-icon');
        if (logoIcon) logoIcon.style.display = 'none';
      }
    }
  });

  onValue(dbRef(db, `negocios/${currentUID}/configuracion_legal`), (snapshot) => {
    if (snapshot.exists()) {
      const config = snapshot.val();
      document.getElementById('ajustes-prefijo').value = config.prefijo_documento || "";
      document.getElementById('ajustes-leyenda').value = config.leyenda || "";
    }
  });

  onValue(dbRef(db, `negocios/${currentUID}/inventario`), (snapshot) => {
    inventarioBase = snapshot.exists() ? snapshot.val() : {};
    actualizarMetricasInventario();
    procesarDashboard();
  });

  onValue(dbRef(db, `negocios/${currentUID}/cierres_caja`), (snapshot) => {
    cierresCaja = snapshot.exists() ? snapshot.val() : {};
    actualizarBotonEstadoCierre();
    procesarDashboard();
    if (document.getElementById('modal-cierre-caja')?.style.display === 'flex') {
      calcularCierreCaja();
      renderizarHistorialCierres();
    }
  });

  onValue(dbRef(db, `negocios/${currentUID}/aperturas_caja`), (snapshot) => {
    aperturasCaja = snapshot.exists() ? snapshot.val() : {};
    procesarDashboard();
    if (document.getElementById('modal-cierre-caja')?.style.display === 'flex') {
      const fechaSel = document.getElementById('cierre-fecha')?.value;
      if (fechaSel && !cierresCaja[fechaSel]) {
        const baseGuardada = Number(aperturasCaja[fechaSel]?.base_inicial) || 0;
        const baseEl = document.getElementById('cierre-base-inicial');
        if (baseEl && document.activeElement !== baseEl) {
          baseEl.value = baseGuardada > 0 ? new Intl.NumberFormat('es-CO').format(baseGuardada) : '';
        }
      }
      calcularCierreCaja();
    }
  });

  const ventasRef = dbRef(db, `negocios/${currentUID}/historial`);
  const movRef = dbRef(db, `negocios/${currentUID}/movimientos_caja`);

  Promise.all([get(ventasRef), get(movRef)]).then(() => {
    onValue(ventasRef, (snapshot) => {
      historialGlobal = [];
      if (snapshot.exists()) {
        const data = snapshot.val();
        for (const key in data) historialGlobal.push({ id: key, ...data[key] });
      }
      actualizarAmbasPestanas();
    });

    onValue(movRef, (snapshot) => {
      movimientosCaja = [];
      if (snapshot.exists()) {
        const data = snapshot.val();
        for (const key in data) movimientosCaja.push({ id: key, ...data[key] });
      }
      actualizarAmbasPestanas();
    });
  });
}

function actualizarAmbasPestanas() {
  procesarDashboard();
  procesarTablaFlujoCaja();
  if (document.getElementById('modal-fiados')?.style.display === 'flex') {
    window.renderizarTablaFiados();
  }
  if (document.getElementById('modal-cierre-caja')?.style.display === 'flex') {
    calcularCierreCaja();
  }
}

function actualizarBotonEstadoCierre() {
  const btn = document.getElementById('btn-abrir-cierre-caja');
  if (!btn) return;
  const hoy = obtenerFechaLocalYYYYMMDD(new Date());
  if (cierresCaja[hoy]) {
    btn.classList.add('cerrado');
    btn.innerHTML = `<i class="fas fa-check-circle"></i> Caja Cerrada Hoy`;
  } else {
    btn.classList.remove('cerrado');
    btn.innerHTML = `<i class="fas fa-cash-register"></i> Cierre de Caja`;
  }
}

// ==============================================================
// MÉTRICAS DE INVENTARIO (CAPITAL Y STOCK BAJO)
// ==============================================================
function actualizarMetricasInventario() {
  let capitalCosto = 0;
  let valorVentaEstimado = 0;
  let conteoStockBajo = 0;

  Object.values(inventarioBase).forEach(prod => {
    const stock = Number(prod.stock) || 0;
    const costo = Number(prod.costo) || 0;
    const precio = Number(prod.precio) || 0;
    if (stock > 0) {
      capitalCosto += costo * stock;
      valorVentaEstimado += precio * stock;
    }
    if (stock <= 5) conteoStockBajo++;
  });

  const elCap = document.getElementById('dash-valor-inventario');
  const elVenta = document.getElementById('dash-valor-venta-inv');
  const elBajo = document.getElementById('dash-stock-bajo');

  if (elCap) elCap.textContent = formatearMoneda(capitalCosto);
  if (elVenta) elVenta.textContent = `Venta est.: ${formatearMoneda(valorVentaEstimado)}`;
  if (elBajo) elBajo.textContent = conteoStockBajo;
}

// ==============================================================
// LÓGICA DE FECHAS
// ==============================================================
function obtenerLimitesDeFecha(filtro) {
  const ahora = new Date();
  let inicio, fin;

  if (filtro === 'esta_semana') {
    const d = new Date(ahora);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    inicio = new Date(d.setDate(diff));
    inicio.setHours(0, 0, 0, 0);
    fin = new Date(inicio);
    fin.setDate(inicio.getDate() + 6);
    fin.setHours(23, 59, 59, 999);
  } else if (filtro === 'este_mes') {
    inicio = new Date(ahora.getFullYear(), ahora.getMonth(), 1);
    fin = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0, 23, 59, 59);
  } else if (filtro === 'mes_anterior') {
    inicio = new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1);
    fin = new Date(ahora.getFullYear(), ahora.getMonth(), 0, 23, 59, 59);
  } else if (filtro === 'este_año') {
    inicio = new Date(ahora.getFullYear(), 0, 1);
    fin = new Date(ahora.getFullYear(), 11, 31, 23, 59, 59);
  }
  return { inicio, fin };
}

function obtenerSaldoFiado(venta) {
  if (typeof venta.saldo_pendiente === 'number') return venta.saldo_pendiente;
  const abonado = Number(venta.total_abonado) || 0;
  return Math.max(0, (Number(venta.total_venta) || 0) - abonado);
}

// ==============================================================
// PESTAÑA 1: PROCESAR DASHBOARD
// ==============================================================
function procesarDashboard() {
  const selectFiltro = document.getElementById('filtro-periodo');
  if (!selectFiltro) return;
  const filtro = selectFiltro.value;
  const { inicio, fin } = obtenerLimitesDeFecha(filtro);

  let ventasTotales = 0;
  let gananciaSoloVentas = 0;
  let totalCostoVentas = 0;
  let cuentasPorCobrar = 0;
  let cantidadProductosVendidos = 0;
  let totalFiadosPendientes = 0;
  let cantidadFiadosPendientes = 0;

  const resumenPorFecha = {};
  const mapaProductos = {};

  historialGlobal.forEach(venta => {
    if (venta.metodo_pago === 'Fiado') {
      const saldo = obtenerSaldoFiado(venta);
      if (saldo > 0) {
        totalFiadosPendientes += saldo;
        cantidadFiadosPendientes++;
      }
    }

    if (!venta.fecha_filtro) return;
    const partesFecha = venta.fecha_filtro.split('-');
    const fechaVentaObj = new Date(partesFecha[0], partesFecha[1] - 1, partesFecha[2]);

    if (fechaVentaObj >= inicio && fechaVentaObj <= fin) {
      const totalVentaNum = Number(venta.total_venta) || 0;
      ventasTotales += totalVentaNum;

      if (venta.metodo_pago === 'Plataforma (Crédito)') {
        const saldoFaltante = totalVentaNum - (Number(venta.cuota_inicial) || 0);
        cuentasPorCobrar += saldoFaltante;
      }

      let costoTotalItems = 0;
      if (venta.items && Array.isArray(venta.items)) {
        venta.items.forEach(item => {
          const cant = Number(item.cantidad) || 0;
          const precioSalida = Number(item.precio_unitario) || 0;
          const subtotalItem = Number(item.subtotal) || (precioSalida * cant);
          const costoUnitario = (typeof item.costo_unitario === 'number')
            ? item.costo_unitario
            : (inventarioBase[item.id] && inventarioBase[item.id].costo ? Number(inventarioBase[item.id].costo) : 0);

          cantidadProductosVendidos += cant;
          const costoItemTotal = costoUnitario * cant;
          costoTotalItems += costoItemTotal;

          const clave = `${item.id || item.nombre}_${precioSalida}_${costoUnitario}`;
          if (!mapaProductos[clave]) {
            mapaProductos[clave] = {
              nombre: item.nombre || 'Producto',
              cantidad: 0,
              costoUnitario: costoUnitario,
              precioSalida: precioSalida,
              totalVenta: 0,
              totalCosto: 0,
              ganancia: 0
            };
          }
          mapaProductos[clave].cantidad += cant;
          mapaProductos[clave].totalVenta += subtotalItem;
          mapaProductos[clave].totalCosto += costoItemTotal;
          mapaProductos[clave].ganancia += (subtotalItem - costoItemTotal);
        });
      }

      totalCostoVentas += costoTotalItems;
      gananciaSoloVentas += (totalVentaNum - costoTotalItems);

      const claveFecha = venta.fecha_filtro;
      if (!resumenPorFecha[claveFecha]) resumenPorFecha[claveFecha] = 0;
      resumenPorFecha[claveFecha] += totalVentaNum;
    }
  });

  detalleProductosPeriodo = Object.values(mapaProductos).sort((a, b) => b.ganancia - a.ganancia);
  resumenVentasPeriodo = {
    totalVendido: ventasTotales,
    totalCosto: totalCostoVentas,
    totalGanancia: gananciaSoloVentas
  };

  // Calcular Dinero en Caja de HOY (antes de cerrar caja; al cerrar queda en $0)
  const hoy = obtenerFechaLocalYYYYMMDD(new Date());
  const elDineroCaja = document.getElementById('dash-dinero-caja');
  const elDineroDetalle = document.getElementById('dash-dinero-caja-detalle');

  if (cierresCaja[hoy]) {
    if (elDineroCaja) elDineroCaja.textContent = formatearMoneda(0);
    if (elDineroDetalle) {
      elDineroDetalle.className = 'trend up';
      elDineroDetalle.textContent = 'Caja cerrada hoy';
    }
  } else {
    const baseHoy = Number(aperturasCaja[hoy]?.base_inicial) || 0;
    let efHoy = baseHoy;
    let trHoy = 0;

    historialGlobal.forEach(venta => {
      if (venta.fecha_filtro !== hoy) return;
      const totalV = Number(venta.total_venta) || 0;
      if (venta.metodo_pago === 'Efectivo') efHoy += totalV;
      else if (venta.metodo_pago === 'Transferencia') trHoy += totalV;
      else if (venta.metodo_pago === 'Plataforma (Crédito)') efHoy += Number(venta.cuota_inicial) || 0;
      else if (venta.metodo_pago === 'Fiado' && Array.isArray(venta.abonos)) {
        venta.abonos.forEach(a => {
          if (a.nota === 'Abono inicial al fiar') efHoy += Number(a.monto) || 0;
        });
      }
    });

    movimientosCaja.forEach(mov => {
      if (obtenerFechaLocalYYYYMMDD(mov.fecha) !== hoy) return;
      const val = Number(mov.valor) || 0;
      const metodo = mov.metodo || 'efectivo';
      if (metodo === 'transferencia') {
        // Solo ingresos por transferencia; egresos bancarios no restan del cajón
        if (mov.tipo === 'ingreso') trHoy += val;
      } else {
        if (mov.tipo === 'ingreso') efHoy += val;
        else if (mov.tipo === 'egreso') efHoy -= val;
      }
    });

    const totalEnCajaHoy = efHoy + trHoy;
    if (elDineroCaja) elDineroCaja.textContent = formatearMoneda(totalEnCajaHoy);
    if (elDineroDetalle) {
      elDineroDetalle.className = 'trend normal';
      elDineroDetalle.textContent = `Ef: ${formatearMoneda(efHoy)} · Tr: ${formatearMoneda(trHoy)}`;
    }
  }

  document.getElementById('dash-ventas').textContent = formatearMoneda(ventasTotales);
  document.getElementById('dash-creditos').textContent = formatearMoneda(cuentasPorCobrar);
  document.getElementById('dash-cant-prods').textContent = cantidadProductosVendidos;

  const elGanVentas = document.getElementById('dash-ganancia-ventas');
  if (elGanVentas) elGanVentas.textContent = formatearMoneda(gananciaSoloVentas);

  const elFiados = document.getElementById('dash-fiados');
  const elFiadosCount = document.getElementById('dash-fiados-count');
  if (elFiados) elFiados.textContent = formatearMoneda(totalFiadosPendientes);
  if (elFiadosCount) elFiadosCount.textContent = `${cantidadFiadosPendientes} pendiente${cantidadFiadosPendientes === 1 ? '' : 's'}`;

  actualizarGrafica(resumenPorFecha);
}

// ==============================================================
// MÓDULO DE CIERRE DE CAJA DIARIO
// ==============================================================
window.abrirModalCierreCaja = function() {
  const inputFecha = document.getElementById('cierre-fecha');
  const hoy = obtenerFechaLocalYYYYMMDD(new Date());
  if (inputFecha) inputFecha.value = hoy;

  window.cambiarSubtabCierre('hoy');
  cargarCierreDeFecha(hoy);
  renderizarHistorialCierres();
  document.getElementById('modal-cierre-caja').style.display = 'flex';
};

window.cerrarModalCierreCaja = function() {
  document.getElementById('modal-cierre-caja').style.display = 'none';
};

window.cambiarSubtabCierre = function(vista) {
  const vistaHoy = document.getElementById('cierre-vista-hoy');
  const vistaHist = document.getElementById('cierre-vista-historial');
  const btnHoy = document.getElementById('btn-cierre-tab-hoy');
  const btnHist = document.getElementById('btn-cierre-tab-historial');

  if (vista === 'hoy') {
    if (vistaHoy) vistaHoy.style.display = 'block';
    if (vistaHist) vistaHist.style.display = 'none';
    if (btnHoy) btnHoy.classList.add('active');
    if (btnHist) btnHist.classList.remove('active');
  } else {
    if (vistaHoy) vistaHoy.style.display = 'none';
    if (vistaHist) vistaHist.style.display = 'block';
    if (btnHoy) btnHoy.classList.remove('active');
    if (btnHist) btnHist.classList.add('active');
    renderizarHistorialCierres();
  }
};

function cargarCierreDeFecha(fecha) {
  const cierreGuardado = cierresCaja[fecha];
  const aperturaGuardada = aperturasCaja[fecha];
  const baseEl = document.getElementById('cierre-base-inicial');
  const realEfEl = document.getElementById('cierre-real-efectivo');
  const realTrEl = document.getElementById('cierre-real-transf');
  const obsEl = document.getElementById('cierre-observaciones');

  if (cierreGuardado) {
    if (baseEl) baseEl.value = cierreGuardado.base_inicial ? new Intl.NumberFormat('es-CO').format(cierreGuardado.base_inicial) : '';
    if (realEfEl) realEfEl.value = new Intl.NumberFormat('es-CO').format(cierreGuardado.contado_efectivo || 0);
    if (realTrEl) realTrEl.value = new Intl.NumberFormat('es-CO').format(cierreGuardado.contado_transferencia || 0);
    if (obsEl) obsEl.value = cierreGuardado.observaciones || '';
  } else {
    const baseDia = Number(aperturaGuardada?.base_inicial) || 0;
    if (baseEl) baseEl.value = baseDia > 0 ? new Intl.NumberFormat('es-CO').format(baseDia) : '';
    if (realEfEl) realEfEl.value = '';
    if (realTrEl) realTrEl.value = '';
    if (obsEl) obsEl.value = '';
  }

  calcularCierreCaja();
}

function calcularCierreCaja() {
  const fecha = document.getElementById('cierre-fecha')?.value || obtenerFechaLocalYYYYMMDD(new Date());
  const baseInicial = leerNumeroInput('cierre-base-inicial');

  let ventasEfectivo = 0;
  let ventasTransferencia = 0;
  let cuotasIniciales = 0;
  let abonosInicialesFiado = 0;

  historialGlobal.forEach(venta => {
    if (venta.fecha_filtro !== fecha) return;
    const totalVenta = Number(venta.total_venta) || 0;

    if (venta.metodo_pago === 'Efectivo') {
      ventasEfectivo += totalVenta;
    } else if (venta.metodo_pago === 'Transferencia') {
      ventasTransferencia += totalVenta;
    } else if (venta.metodo_pago === 'Plataforma (Crédito)') {
      cuotasIniciales += Number(venta.cuota_inicial) || 0;
    } else if (venta.metodo_pago === 'Fiado') {
      if (Array.isArray(venta.abonos)) {
        venta.abonos.forEach(a => {
          if (a.nota === 'Abono inicial al fiar') abonosInicialesFiado += Number(a.monto) || 0;
        });
      }
    }
  });

  let ingresosEfectivo = 0;
  let egresosEfectivo = 0;
  let ingresosTransf = 0;
  let egresosTransf = 0;

  movimientosCaja.forEach(mov => {
    if (obtenerFechaLocalYYYYMMDD(mov.fecha) !== fecha) return;
    const val = Number(mov.valor) || 0;
    const metodo = mov.metodo || 'efectivo';

    if (metodo === 'transferencia') {
      if (mov.tipo === 'ingreso') ingresosTransf += val;
      else if (mov.tipo === 'egreso') egresosTransf += val;
    } else {
      if (mov.tipo === 'ingreso') ingresosEfectivo += val;
      else if (mov.tipo === 'egreso') egresosEfectivo += val;
    }
  });

  const esperadoEfectivo = baseInicial + ventasEfectivo + cuotasIniciales + abonosInicialesFiado + ingresosEfectivo - egresosEfectivo;
  // Transferencia solo suma lo recibido hoy (los egresos bancarios van como dato informativo aparte)
  const esperadoTransf = ventasTransferencia + ingresosTransf;
  const esperadoTotal = esperadoEfectivo + esperadoTransf;

  cierreCalculadoActual = {
    fecha,
    baseInicial,
    ventasEfectivo,
    ventasTransferencia,
    cuotasIniciales,
    abonosInicialesFiado,
    ingresosEfectivo,
    egresosEfectivo,
    ingresosTransf,
    egresosTransf,
    esperadoEfectivo,
    esperadoTransf,
    esperadoTotal
  };

  document.getElementById('cierre-esp-efectivo').textContent = formatearMoneda(esperadoEfectivo);
  document.getElementById('cierre-esp-transf').textContent = formatearMoneda(esperadoTransf);
  document.getElementById('cierre-esp-total').textContent = formatearMoneda(esperadoTotal);

  document.getElementById('cierre-det-efectivo').innerHTML = `
    <div class="cierre-desglose-row"><span>Base inicial:</span><strong>${formatearMoneda(baseInicial)}</strong></div>
    <div class="cierre-desglose-row"><span>Ventas efectivo:</span><strong>+ ${formatearMoneda(ventasEfectivo)}</strong></div>
    ${cuotasIniciales > 0 ? `<div class="cierre-desglose-row"><span>Cuotas iniciales (Créditos):</span><strong>+ ${formatearMoneda(cuotasIniciales)}</strong></div>` : ''}
    ${abonosInicialesFiado > 0 ? `<div class="cierre-desglose-row"><span>Abonos iniciales (Fiados):</span><strong>+ ${formatearMoneda(abonosInicialesFiado)}</strong></div>` : ''}
    <div class="cierre-desglose-row"><span>Ingresos extra (Ef.):</span><strong style="color:#16a34a;">+ ${formatearMoneda(ingresosEfectivo)}</strong></div>
    <div class="cierre-desglose-row"><span>Egresos (Ef.):</span><strong style="color:#dc2626;">- ${formatearMoneda(egresosEfectivo)}</strong></div>
  `;

  document.getElementById('cierre-det-transf').innerHTML = `
    <div class="cierre-desglose-row"><span>Ventas transferencia:</span><strong>+ ${formatearMoneda(ventasTransferencia)}</strong></div>
    <div class="cierre-desglose-row"><span>Ingresos extra (Tr.):</span><strong style="color:#16a34a;">+ ${formatearMoneda(ingresosTransf)}</strong></div>
    ${egresosTransf > 0 ? `
      <div class="cierre-desglose-row" style="margin-top:6px; padding-top:6px; border-top:1px dashed var(--border-color); color:#64748b;">
        <span>Pagado desde Nequi/Banco (informativo):</span>
        <strong style="color:#dc2626;">- ${formatearMoneda(egresosTransf)}</strong>
      </div>
    ` : ''}
  `;

  const estadoBox = document.getElementById('cierre-estado-dia');
  const cierrePrevio = cierresCaja[fecha];
  if (estadoBox) {
    if (cierrePrevio) {
      const horaGuardado = new Date(cierrePrevio.fecha_guardado).toLocaleTimeString('es-CO', { timeStyle: 'short' });
      estadoBox.innerHTML = `<span class="badge-mov ingreso"><i class="fas fa-lock"></i> Cerrada (${horaGuardado})</span>`;
    } else {
      estadoBox.innerHTML = `<span class="badge-mov" style="background:#fef3c7; color:#b45309; border:1px solid #fde68a;"><i class="fas fa-lock-open"></i> Caja Abierta</span>`;
    }
  }

  actualizarCuadreCierre();
}

function actualizarCuadreCierre() {
  if (!cierreCalculadoActual) return;
  const realEfStr = document.getElementById('cierre-real-efectivo')?.value.trim() || '';
  const realTrStr = document.getElementById('cierre-real-transf')?.value.trim() || '';
  const cuadreBox = document.getElementById('cierre-cuadre-box');
  if (!cuadreBox) return;

  if (realEfStr === '' && realTrStr === '') {
    cuadreBox.style.display = 'none';
    return;
  }

  const contadoEf = realEfStr !== '' ? leerNumeroInput('cierre-real-efectivo') : cierreCalculadoActual.esperadoEfectivo;
  const contadoTr = realTrStr !== '' ? leerNumeroInput('cierre-real-transf') : cierreCalculadoActual.esperadoTransf;

  const difEf = realEfStr !== '' ? (contadoEf - cierreCalculadoActual.esperadoEfectivo) : 0;
  const difTr = realTrStr !== '' ? (contadoTr - cierreCalculadoActual.esperadoTransf) : 0;

  cuadreBox.style.display = 'block';

  if (difEf === 0 && difTr === 0) {
    cuadreBox.className = 'cierre-cuadre-box ok';
    cuadreBox.innerHTML = `
      <div style="display:flex; align-items:center; gap:10px; font-weight:700; font-size:14px;">
        <i class="fas fa-check-circle" style="font-size:20px;"></i>
        <span>¡Excelente! La caja está completamente cuadrada.</span>
      </div>
    `;
    return;
  }

  const hayFaltante = difEf < 0 || difTr < 0;
  cuadreBox.className = hayFaltante ? 'cierre-cuadre-box alerta' : 'cierre-cuadre-box sobrante';

  let html = '';

  if (realEfStr !== '') {
    if (difEf < 0) {
      const monto = Math.abs(difEf);
      html += `
        <div class="cierre-ajuste-item">
          <div><strong>Efectivo:</strong> Faltan <strong>${formatearMoneda(monto)}</strong> en caja. <small style="display:block;">¿Se sacó dinero para un gasto sin anotar?</small></div>
          <button type="button" class="btn-ajuste-rapido egreso" onclick="abrirMovimientoDesdeCierre('egreso', ${monto}, 'efectivo')">
            <i class="fas fa-minus-circle"></i> Anotar Egreso (${formatearMoneda(monto)})
          </button>
        </div>
      `;
    } else if (difEf > 0) {
      html += `
        <div class="cierre-ajuste-item">
          <div><strong>Efectivo:</strong> Sobran <strong>${formatearMoneda(difEf)}</strong> en caja. <small style="display:block;">¿Ingresó dinero extra sin registrar?</small></div>
          <button type="button" class="btn-ajuste-rapido ingreso" onclick="abrirMovimientoDesdeCierre('ingreso', ${difEf}, 'efectivo')">
            <i class="fas fa-plus-circle"></i> Anotar Ingreso (${formatearMoneda(difEf)})
          </button>
        </div>
      `;
    } else {
      html += `<div class="cierre-ajuste-item"><div><strong>Efectivo:</strong> Cuadrado ($0 diferencia)</div></div>`;
    }
  }

  if (realTrStr !== '') {
    if (difTr < 0) {
      const monto = Math.abs(difTr);
      html += `
        <div class="cierre-ajuste-item">
          <div><strong>Transferencia:</strong> Faltan <strong>${formatearMoneda(monto)}</strong> por confirmar en cuenta. <small style="display:block;">Revisa los comprobantes del día o si el cliente pagó en efectivo.</small></div>
        </div>
      `;
    } else if (difTr > 0) {
      html += `
        <div class="cierre-ajuste-item">
          <div><strong>Transferencia:</strong> Sobran <strong>${formatearMoneda(difTr)}</strong>. <small style="display:block;">¿Llegó un pago o ingreso extra por transferencia?</small></div>
          <button type="button" class="btn-ajuste-rapido ingreso" onclick="abrirMovimientoDesdeCierre('ingreso', ${difTr}, 'transferencia')">
            <i class="fas fa-plus-circle"></i> Anotar Ingreso Tr. (${formatearMoneda(difTr)})
          </button>
        </div>
      `;
    } else {
      html += `<div class="cierre-ajuste-item"><div><strong>Transferencia:</strong> Cuadrada ($0 diferencia)</div></div>`;
    }
  }

  cuadreBox.innerHTML = html;
}

window.abrirMovimientoDesdeCierre = function(tipo = 'egreso', montoSugerido = 0, metodoSugerido = 'efectivo') {
  const fechaCierre = document.getElementById('cierre-fecha')?.value || obtenerFechaLocalYYYYMMDD(new Date());
  const hoy = obtenerFechaLocalYYYYMMDD(new Date());
  fechaMovimientoForzada = (fechaCierre !== hoy) ? fechaCierre : null;

  document.getElementById('form-movimiento').reset();

  const radioTipo = document.querySelector(`input[name="mov_tipo"][value="${tipo}"]`);
  if (radioTipo) radioTipo.checked = true;

  const radioMetodo = document.querySelector(`input[name="mov_metodo"][value="${metodoSugerido}"]`);
  if (radioMetodo) radioMetodo.checked = true;

  const inputValor = document.getElementById('mov-valor');
  if (inputValor && montoSugerido > 0) {
    inputValor.value = new Intl.NumberFormat('es-CO').format(montoSugerido);
  }

  document.getElementById('modal-movimiento').style.display = 'flex';
  setTimeout(() => document.getElementById('mov-concepto')?.focus(), 100);
};

window.guardarCierreCaja = async function() {
  if (!cierreCalculadoActual) return;

  if (!navigator.onLine) {
    Swal.fire({ icon: 'error', title: 'Sin internet', text: 'Necesitas conexión para guardar el cierre de caja.', confirmButtonColor: '#ef4444' });
    return;
  }

  const realEfStr = document.getElementById('cierre-real-efectivo')?.value.trim() || '';
  const realTrStr = document.getElementById('cierre-real-transf')?.value.trim() || '';

  if (realEfStr === '' && realTrStr === '') {
    Swal.fire({
      icon: 'warning',
      title: 'Falta el conteo real',
      text: 'Escribe cuánto contaste en Efectivo y/o Transferencia antes de cerrar la caja.',
      confirmButtonColor: '#0ea5e9'
    });
    return;
  }

  const contadoEf = realEfStr !== '' ? leerNumeroInput('cierre-real-efectivo') : 0;
  const contadoTr = realTrStr !== '' ? leerNumeroInput('cierre-real-transf') : 0;
  const difEf = contadoEf - cierreCalculadoActual.esperadoEfectivo;
  const difTr = contadoTr - cierreCalculadoActual.esperadoTransf;
  const difTotal = difEf + difTr;
  const observaciones = document.getElementById('cierre-observaciones')?.value.trim() || '';

  if (difEf !== 0 || difTr !== 0) {
    const confirmacion = await Swal.fire({
      icon: 'warning',
      title: 'Hay una diferencia en caja',
      html: `Efectivo: <b>${difEf >= 0 ? '+' : ''}${formatearMoneda(difEf)}</b><br>Transferencia: <b>${difTr >= 0 ? '+' : ''}${formatearMoneda(difTr)}</b><br><br>¿Deseas guardar el cierre con esta diferencia o prefieres registrar primero el ingreso/egreso?`,
      showCancelButton: true,
      confirmButtonText: 'Guardar así',
      cancelButtonText: 'Volver y ajustar',
      confirmButtonColor: '#f59e0b',
      cancelButtonColor: '#64748b'
    });
    if (!confirmacion.isConfirmed) return;
  }

  const btn = document.getElementById('btn-guardar-cierre');
  btn.disabled = true;
  btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Guardando...`;

  try {
    const registroCierre = {
      fecha: cierreCalculadoActual.fecha,
      fecha_guardado: new Date().toISOString(),
      responsable: document.getElementById('global-nombre-usuario')?.textContent || 'Administrador',
      base_inicial: cierreCalculadoActual.baseInicial,
      esperado_efectivo: cierreCalculadoActual.esperadoEfectivo,
      esperado_transferencia: cierreCalculadoActual.esperadoTransf,
      esperado_total: cierreCalculadoActual.esperadoTotal,
      contado_efectivo: contadoEf,
      contado_transferencia: contadoTr,
      contado_total: contadoEf + contadoTr,
      diferencia_efectivo: difEf,
      diferencia_transferencia: difTr,
      diferencia_total: difTotal,
      estado: (difEf === 0 && difTr === 0) ? 'cuadrado' : 'con_diferencia',
      observaciones: observaciones
    };

    await set(dbRef(db, `negocios/${currentUID}/cierres_caja/${cierreCalculadoActual.fecha}`), registroCierre);

    Swal.fire({
      icon: 'success',
      title: '¡Cierre de Caja Guardado!',
      text: `Cierre del ${cierreCalculadoActual.fecha} registrado correctamente.`,
      confirmButtonColor: '#10b981'
    });
  } catch (err) {
    console.error(err);
    Swal.fire({ icon: 'error', title: 'Error', text: 'No se pudo guardar el cierre de caja.', confirmButtonColor: '#ef4444' });
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fas fa-lock"></i> Confirmar y Guardar Cierre`;
  }
};

function renderizarHistorialCierres() {
  const tbody = document.getElementById('tabla-cierres');
  if (!tbody) return;
  tbody.innerHTML = '';

  const lista = Object.values(cierresCaja).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  if (lista.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 20px; color: var(--text-muted);">No hay cierres guardados todavía.</td></tr>`;
    return;
  }

  lista.forEach(c => {
    const esCuadrado = c.estado === 'cuadrado' || (c.diferencia_efectivo === 0 && c.diferencia_transferencia === 0);
    const difTotal = (Number(c.diferencia_efectivo) || 0) + (Number(c.diferencia_transferencia) || 0);
    const badge = esCuadrado
      ? `<span class="badge-mov ingreso">Cuadrado</span>`
      : `<span class="badge-mov egreso">${difTotal > 0 ? '+' : ''}${formatearMoneda(difTotal)}</span>`;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${c.fecha}</strong><div style="font-size:11px; color:var(--text-muted);">${c.responsable || ''}</div></td>
      <td style="text-align: right; font-size:12px;">
        <div>Ef: ${formatearMoneda(c.esperado_efectivo)}</div>
        <div style="color:#0284c7;">Tr: ${formatearMoneda(c.esperado_transferencia)}</div>
      </td>
      <td style="text-align: right; font-size:12px; font-weight:600;">
        <div>Ef: ${formatearMoneda(c.contado_efectivo)}</div>
        <div style="color:#0284c7;">Tr: ${formatearMoneda(c.contado_transferencia)}</div>
      </td>
      <td style="text-align: center;">${badge}</td>
      <td style="font-size:12px;">${c.observaciones || '-'}</td>
      <td style="text-align: center;">
        <button onclick="eliminarCierreCaja('${c.fecha}')" style="background: none; border: none; color: #ef4444; cursor: pointer;" title="Eliminar cierre"><i class="fas fa-trash-alt"></i></button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

window.eliminarCierreCaja = function(fecha) {
  Swal.fire({
    title: `¿Eliminar cierre del ${fecha}?`,
    text: "Podrás volver a realizar el cierre de ese día.",
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#ef4444',
    cancelButtonColor: '#64748b',
    confirmButtonText: 'Sí, eliminar',
    cancelButtonText: 'Cancelar'
  }).then(async (result) => {
    if (result.isConfirmed) {
      try {
        await remove(dbRef(db, `negocios/${currentUID}/cierres_caja/${fecha}`));
        Swal.fire({ icon: 'success', title: 'Cierre eliminado', showConfirmButton: false, timer: 1200 });
      } catch (e) {
        Swal.fire({ icon: 'error', title: 'Error al eliminar' });
      }
    }
  });
};

// Eventos de inputs del Cierre de Caja
const cierreFechaEl = document.getElementById('cierre-fecha');
if (cierreFechaEl) {
  cierreFechaEl.addEventListener('change', (e) => cargarCierreDeFecha(e.target.value));
}

['cierre-base-inicial', 'cierre-real-efectivo', 'cierre-real-transf'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('input', function() {
      const val = this.value.replace(/\D/g, '');
      this.value = val ? new Intl.NumberFormat('es-CO').format(val) : '';
      if (id === 'cierre-base-inicial') calcularCierreCaja();
      else actualizarCuadreCierre();
    });
  }
});

const baseInicialCierreEl = document.getElementById('cierre-base-inicial');
if (baseInicialCierreEl) {
  baseInicialCierreEl.addEventListener('change', async () => {
    if (!currentUID || !navigator.onLine) return;
    const fecha = document.getElementById('cierre-fecha')?.value || obtenerFechaLocalYYYYMMDD(new Date());
    if (cierresCaja[fecha]) return;
    const montoBase = leerNumeroInput('cierre-base-inicial');
    try {
      await set(dbRef(db, `negocios/${currentUID}/aperturas_caja/${fecha}`), {
        fecha: fecha,
        base_inicial: montoBase,
        hora_apertura: new Date().toISOString(),
        responsable: document.getElementById('global-nombre-usuario')?.textContent || 'Administrador'
      });
    } catch (e) {
      console.error('Error guardando base inicial:', e);
    }
  });
}

// ==============================================================
// MODAL: DETALLE DE PRODUCTOS VENDIDOS Y GANANCIA
// ==============================================================
window.abrirModalDetalleVentas = function() {
  const selectFiltro = document.getElementById('filtro-periodo');
  const textoPeriodo = selectFiltro ? selectFiltro.options[selectFiltro.selectedIndex].text : 'Mes Actual';
  document.getElementById('modal-ventas-periodo').textContent = textoPeriodo;

  document.getElementById('det-total-vendido').textContent = formatearMoneda(resumenVentasPeriodo.totalVendido);
  document.getElementById('det-total-costo').textContent = formatearMoneda(resumenVentasPeriodo.totalCosto);
  document.getElementById('det-total-ganancia').textContent = formatearMoneda(resumenVentasPeriodo.totalGanancia);

  const tbody = document.getElementById('tabla-detalle-ventas');
  tbody.innerHTML = '';

  if (detalleProductosPeriodo.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 25px; color: var(--text-muted);">No hay productos vendidos en este periodo.</td></tr>`;
  } else {
    detalleProductosPeriodo.forEach(item => {
      const tr = document.createElement('tr');
      const colorGanancia = item.ganancia >= 0 ? '#059669' : '#dc2626';
      tr.innerHTML = `
        <td><strong>${item.nombre}</strong></td>
        <td style="text-align: center;">${item.cantidad}</td>
        <td style="text-align: right; color: var(--text-muted);">${formatearMoneda(item.costoUnitario)}</td>
        <td style="text-align: right;">${formatearMoneda(item.precioSalida)}</td>
        <td style="text-align: right; font-weight: 600;">${formatearMoneda(item.totalVenta)}</td>
        <td style="text-align: right; font-weight: bold; color: ${colorGanancia};">${formatearMoneda(item.ganancia)}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  document.getElementById('modal-detalle-ventas').style.display = 'flex';
};

window.cerrarModalDetalleVentas = function() {
  document.getElementById('modal-detalle-ventas').style.display = 'none';
};

// ==============================================================
// MODAL: CARTERA DE FIADOS Y ABONOS
// ==============================================================
window.abrirModalFiados = function() {
  window.renderizarTablaFiados();
  document.getElementById('modal-fiados').style.display = 'flex';
};

window.cerrarModalFiados = function() {
  document.getElementById('modal-fiados').style.display = 'none';
};

window.renderizarTablaFiados = function() {
  const filtroEstado = document.getElementById('filtro-estado-fiados')?.value || 'pendiente';
  const tbody = document.getElementById('tabla-fiados');
  if (!tbody) return;
  tbody.innerHTML = '';

  const fiados = historialGlobal
    .filter(v => v.metodo_pago === 'Fiado')
    .filter(v => {
      const saldo = obtenerSaldoFiado(v);
      if (filtroEstado === 'pendiente') return saldo > 0;
      if (filtroEstado === 'pagado') return saldo <= 0;
      return true;
    })
    .sort((a, b) => (a.id < b.id ? 1 : -1));

  if (fiados.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 25px; color: var(--text-muted);">No hay registros de fiados en esta vista.</td></tr>`;
    return;
  }

  fiados.forEach(venta => {
    const total = Number(venta.total_venta) || 0;
    const saldo = obtenerSaldoFiado(venta);
    const abonado = total - saldo;
    const esPagado = saldo <= 0;
    const badgeEstado = esPagado
      ? `<span class="badge-mov ingreso">Pagado</span>`
      : `<span class="badge-mov egreso">Debe ${formatearMoneda(saldo)}</span>`;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <strong>${venta.cliente}</strong>
        ${venta.observaciones ? `<div style="font-size: 11px; color: var(--text-muted);">${venta.observaciones}</div>` : ''}
      </td>
      <td>
        <div>${venta.fecha_hora || venta.fecha_filtro || ''}</div>
        <small style="color: var(--text-muted);">${venta.comprobante || ''}</small>
      </td>
      <td style="text-align: right;">${formatearMoneda(total)}</td>
      <td style="text-align: right; color: #16a34a; font-weight: 600;">${formatearMoneda(abonado)}</td>
      <td style="text-align: right;">${badgeEstado}</td>
      <td style="text-align: center;">
        <div style="display: flex; gap: 6px; justify-content: center;">
          ${!esPagado ? `<button onclick="registrarAbonoFiado('${venta.id}')" style="padding: 6px 10px; background: #10b981; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: bold;"><i class="fas fa-plus-circle"></i> Abonar</button>` : ''}
          <button onclick="verHistorialAbonos('${venta.id}')" style="padding: 6px 10px; background: var(--input-bg); color: var(--text-dark); border: 1px solid var(--border-color); border-radius: 6px; cursor: pointer; font-size: 12px;" title="Ver abonos"><i class="fas fa-history"></i></button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
};

window.registrarAbonoFiado = async function(idVenta) {
  const venta = historialGlobal.find(v => v.id === idVenta);
  if (!venta) return;

  const total = Number(venta.total_venta) || 0;
  const saldoActual = obtenerSaldoFiado(venta);

  const { value: formValues } = await Swal.fire({
    title: `Registrar Abono`,
    html: `
      <div style="text-align: left; font-size: 13px; margin-bottom: 12px;">
        <strong>Cliente:</strong> ${venta.cliente}<br>
        <strong>Saldo actual:</strong> <span style="color: #dc2626; font-weight: bold;">${formatearMoneda(saldoActual)}</span>
      </div>
      <label style="display:block; text-align:left; font-size:12px; margin-bottom:4px;">Monto que abona hoy ($):</label>
      <input id="swal-abono-monto" class="swal2-input" style="margin:0 0 12px 0; width:100%;" placeholder="Ej: 50000" value="${saldoActual}">
      <label style="display:block; text-align:left; font-size:12px; margin-bottom:4px;">Medio en que paga:</label>
      <select id="swal-abono-metodo" class="swal2-input" style="margin:0 0 12px 0; width:100%;">
        <option value="efectivo">Efectivo</option>
        <option value="transferencia">Transferencia</option>
      </select>
      <label style="display:block; text-align:left; font-size:12px; margin-bottom:4px;">Nota (Opcional):</label>
      <input id="swal-abono-nota" class="swal2-input" style="margin:0 0 12px 0; width:100%;" placeholder="Ej: Nequi, parcial...">
      <label style="display:flex; align-items:center; gap:8px; font-size:12px; cursor:pointer; text-align:left;">
        <input type="checkbox" id="swal-abono-flujo" checked>
        <span>Registrar también este abono como Ingreso en Flujo de Caja</span>
      </label>
    `,
    showCancelButton: true,
    confirmButtonText: 'Guardar Abono',
    cancelButtonText: 'Cancelar',
    confirmButtonColor: '#10b981',
    preConfirm: () => {
      const montoRaw = document.getElementById('swal-abono-monto').value.replace(/\D/g, '');
      const monto = Number(montoRaw);
      const metodo = document.getElementById('swal-abono-metodo').value;
      const nota = document.getElementById('swal-abono-nota').value.trim();
      const sumarCaja = document.getElementById('swal-abono-flujo').checked;
      if (!monto || monto <= 0) {
        Swal.showValidationMessage('Ingresa un monto válido mayor a 0.');
        return false;
      }
      if (monto > saldoActual) {
        Swal.showValidationMessage(`El abono no puede superar el saldo pendiente (${formatearMoneda(saldoActual)}).`);
        return false;
      }
      return { monto, metodo, nota, sumarCaja };
    }
  });

  if (!formValues) return;

  if (!navigator.onLine) {
    Swal.fire({ icon: 'error', title: 'Sin internet', text: 'Necesitas conexión para registrar el abono.', confirmButtonColor: '#ef4444' });
    return;
  }

  try {
    const abonosPrevios = Array.isArray(venta.abonos) ? [...venta.abonos] : [];
    abonosPrevios.push({
      fecha: new Date().toISOString(),
      monto: formValues.monto,
      metodo: formValues.metodo,
      nota: formValues.nota || 'Abono a deuda'
    });

    const nuevoSaldo = Math.max(0, saldoActual - formValues.monto);
    const nuevoTotalAbonado = total - nuevoSaldo;

    await update(dbRef(db, `negocios/${currentUID}/historial/${idVenta}`), {
      total_abonado: nuevoTotalAbonado,
      saldo_pendiente: nuevoSaldo,
      total: nuevoTotalAbonado,
      estado_fiado: nuevoSaldo <= 0 ? 'pagado' : 'pendiente',
      abonos: abonosPrevios
    });

    if (formValues.sumarCaja) {
      await set(push(dbRef(db, `negocios/${currentUID}/movimientos_caja`)), {
        tipo: 'ingreso',
        metodo: formValues.metodo,
        es_abono_fiado: true,
        concepto: `Abono fiado: ${venta.cliente} (${venta.comprobante || ''})${formValues.nota ? ' - ' + formValues.nota : ''}`,
        valor: formValues.monto,
        fecha: new Date().toISOString()
      });
    }

    Swal.fire({
      icon: 'success',
      title: nuevoSaldo <= 0 ? '¡Deuda Saldada!' : 'Abono Registrado',
      text: nuevoSaldo <= 0 ? 'Este cliente quedó al día.' : `Saldo restante: ${formatearMoneda(nuevoSaldo)}`,
      confirmButtonColor: '#10b981'
    });
  } catch (err) {
    console.error(err);
    Swal.fire({ icon: 'error', title: 'Error', text: 'No se pudo guardar el abono.', confirmButtonColor: '#ef4444' });
  }
};

window.verHistorialAbonos = function(idVenta) {
  const venta = historialGlobal.find(v => v.id === idVenta);
  if (!venta) return;
  const abonos = Array.isArray(venta.abonos) ? venta.abonos : [];
  const itemsLista = (venta.items || []).map(i => `• ${i.cantidad}x ${i.nombre} (${formatearMoneda(i.subtotal)})`).join('<br>');

  const htmlAbonos = abonos.length === 0
    ? '<p style="color:#64748b; font-size:13px;">Aún no registra abonos.</p>'
    : abonos.map(a => {
        const f = new Date(a.fecha).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
        return `<div style="display:flex; justify-content:space-between; padding:6px 0; border-bottom:1px solid #e2e8f0; font-size:13px;">
          <span>${f} · ${a.nota || 'Abono'}</span>
          <strong style="color:#16a34a;">+ ${formatearMoneda(a.monto)}</strong>
        </div>`;
      }).join('');

  Swal.fire({
    title: venta.cliente,
    html: `
      <div style="text-align:left; font-size:13px; margin-bottom:12px;">
        <strong>Productos fiados:</strong><br>${itemsLista || 'Sin detalle'}
      </div>
      <div style="text-align:left; margin-top:10px;">
        <strong style="font-size:13px;">Historial de Abonos:</strong>
        <div style="margin-top:6px;">${htmlAbonos}</div>
      </div>
    `,
    confirmButtonText: 'Cerrar',
    confirmButtonColor: '#0ea5e9'
  });
};

// ==============================================================
// MODAL: ALERTAS DE STOCK BAJO
// ==============================================================
window.abrirModalStockBajo = function() {
  const tbody = document.getElementById('tabla-stock-bajo');
  tbody.innerHTML = '';

  const bajos = Object.values(inventarioBase)
    .filter(p => (Number(p.stock) || 0) <= 5)
    .sort((a, b) => (Number(a.stock) || 0) - (Number(b.stock) || 0));

  if (bajos.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align: center; padding: 25px; color: #16a34a; font-weight: 600;">¡Todo tu inventario tiene buen stock!</td></tr>`;
  } else {
    bajos.forEach(p => {
      const stock = Number(p.stock) || 0;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${p.codigo || '-'}</td>
        <td><strong>${p.nombre}</strong></td>
        <td>${p.categoria || '-'}</td>
        <td style="text-align: center;"><span class="badge-mov egreso">${stock} un.</span></td>
      `;
      tbody.appendChild(tr);
    });
  }

  document.getElementById('modal-stock-bajo').style.display = 'flex';
};

window.cerrarModalStockBajo = function() {
  document.getElementById('modal-stock-bajo').style.display = 'none';
};

// ==============================================================
// PESTAÑA 2: FLUJO DE CAJA (CON TOTALES INGRESOS Y EGRESOS)
// ==============================================================
function procesarTablaFlujoCaja() {
  const selectFiltroCaja = document.getElementById('filtro-caja-periodo');
  if (!selectFiltroCaja) return;
  const filtro = selectFiltroCaja.value;
  const { inicio, fin } = obtenerLimitesDeFecha(filtro);

  const tbodyMovs = document.getElementById('tabla-movimientos');
  if (!tbodyMovs) return;

  tbodyMovs.innerHTML = '';
  let hayMovimientosEnMes = false;
  let totalIngresos = 0;
  let totalEgresos = 0;

  movimientosCaja.sort((a, b) => new Date(b.fecha) - new Date(a.fecha)).forEach(mov => {
    const fechaMovObj = new Date(mov.fecha);

    if (fechaMovObj >= inicio && fechaMovObj <= fin) {
      hayMovimientosEnMes = true;
      const valorNum = Number(mov.valor) || 0;

      if (mov.tipo === 'egreso') totalEgresos += valorNum;
      else if (mov.tipo === 'ingreso') totalIngresos += valorNum;

      const tr = document.createElement('tr');
      const fechaLegible = new Date(mov.fecha).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
      const badgeClass = mov.tipo === 'egreso' ? 'egreso' : 'ingreso';
      const badgeText = mov.tipo === 'egreso' ? 'Egreso' : 'Ingreso';
      const medioTexto = (mov.metodo === 'transferencia') ? 'Transferencia' : 'Efectivo';
      const signo = mov.tipo === 'egreso' ? '-' : '+';
      const color = mov.tipo === 'egreso' ? '#dc2626' : '#16a34a';

      tr.innerHTML = `
        <td>${fechaLegible}</td>
        <td>
          <span class="badge-mov ${badgeClass}">${badgeText}</span>
          <div style="font-size:10px; color:var(--text-muted); margin-top:3px;">${medioTexto}</div>
        </td>
        <td>${mov.concepto}</td>
        <td style="text-align: right; color: ${color}; font-weight: bold;">${signo} ${formatearMoneda(valorNum)}</td>
        <td style="text-align: center;">
          <button onclick="eliminarMovimiento('${mov.id}')" style="background: none; border: none; color: #ef4444; cursor: pointer;" title="Eliminar"><i class="fas fa-trash-alt"></i></button>
        </td>
      `;
      tbodyMovs.appendChild(tr);
    }
  });

  const elTotIng = document.getElementById('caja-total-ingresos');
  const elTotEgr = document.getElementById('caja-total-egresos');
  if (elTotIng) elTotIng.textContent = formatearMoneda(totalIngresos);
  if (elTotEgr) elTotEgr.textContent = formatearMoneda(totalEgresos);

  if (!hayMovimientosEnMes) {
    tbodyMovs.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">No hay movimientos registrados en este periodo.</td></tr>`;
  }
}

const fPeriodo = document.getElementById('filtro-periodo');
if (fPeriodo) fPeriodo.addEventListener('change', procesarDashboard);

const fCaja = document.getElementById('filtro-caja-periodo');
if (fCaja) fCaja.addEventListener('change', procesarTablaFlujoCaja);

function actualizarGrafica(datosAgrupados) {
  const canvas = document.getElementById('ventasChart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const clavesOrdenadas = Object.keys(datosAgrupados).sort();
  const etiquetas = clavesOrdenadas.map(k => {
    const p = k.split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}` : k;
  });
  const valores = clavesOrdenadas.map(k => datosAgrupados[k]);

  if (miGrafica) miGrafica.destroy();

  miGrafica = new Chart(ctx, {
    type: 'line',
    data: {
      labels: etiquetas.length > 0 ? etiquetas : ['Sin datos'],
      datasets: [{
        label: 'Ventas Brutas ($)',
        data: valores.length > 0 ? valores : [0],
        borderColor: '#10b981',
        backgroundColor: 'rgba(16, 185, 129, 0.1)',
        borderWidth: 3,
        tension: 0.4,
        pointBackgroundColor: '#fff',
        pointBorderColor: '#10b981',
        pointBorderWidth: 2,
        pointRadius: 4,
        fill: true
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (context) => formatearMoneda(context.parsed.y) } }
      },
      scales: {
        y: { beginAtZero: true, ticks: { callback: (value) => '$' + (value / 1000) + 'k' }, grid: { color: '#e2e8f0', drawBorder: false } },
        x: { grid: { display: false } }
      }
    }
  });
}

function formatearMoneda(valor) {
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(valor || 0);
}

// ==============================================================
// REGISTRO Y ELIMINACIÓN DE MOVIMIENTOS (INGRESOS/EGRESOS)
// ==============================================================
window.abrirModalMovimiento = function() {
  fechaMovimientoForzada = null;
  document.getElementById('form-movimiento').reset();
  document.getElementById('modal-movimiento').style.display = 'flex';
};

window.cerrarModalMovimiento = function() {
  fechaMovimientoForzada = null;
  document.getElementById('modal-movimiento').style.display = 'none';
};

const inputValorMov = document.getElementById('mov-valor');
if (inputValorMov) {
  inputValorMov.addEventListener('input', function() {
    let val = this.value.replace(/\D/g, '');
    if (val) this.value = new Intl.NumberFormat('es-CO').format(val);
  });
}

const formMov = document.getElementById('form-movimiento');
if (formMov) {
  formMov.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!navigator.onLine) {
      Swal.fire({ icon: 'error', title: 'Sin internet', text: 'No puedes guardar movimientos de caja sin conexión.', confirmButtonColor: '#e53935' });
      return;
    }

    const btn = document.getElementById('btn-guardar-mov');
    btn.textContent = "Guardando...";
    btn.disabled = true;

    try {
      const tipo = document.querySelector('input[name="mov_tipo"]:checked')?.value || 'egreso';
      const metodo = document.querySelector('input[name="mov_metodo"]:checked')?.value || 'efectivo';
      const concepto = document.getElementById('mov-concepto').value;
      const valor = Number(document.getElementById('mov-valor').value.replace(/\D/g, ''));

      let fechaISO = new Date().toISOString();
      if (fechaMovimientoForzada) {
        const [a, m, d] = fechaMovimientoForzada.split('-').map(Number);
        fechaISO = new Date(a, m - 1, d, 18, 0, 0).toISOString();
      }

      await set(push(dbRef(db, `negocios/${currentUID}/movimientos_caja`)), {
        tipo: tipo,
        metodo: metodo,
        concepto: concepto,
        valor: valor,
        fecha: fechaISO
      });

      cerrarModalMovimiento();
      Swal.fire({ icon: 'success', title: 'Movimiento Registrado', showConfirmButton: false, timer: 1300 });
    } catch (error) {
      Swal.fire({ icon: 'error', title: 'Error', text: 'No se pudo guardar el movimiento.', confirmButtonColor: '#ef4444' });
    } finally {
      btn.textContent = "Guardar";
      btn.disabled = false;
    }
  });
}

window.eliminarMovimiento = function(id) {
  Swal.fire({
    title: '¿Eliminar movimiento?',
    text: "Esto afectará las ganancias y totales del periodo.",
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#ef4444',
    cancelButtonColor: '#64748b',
    confirmButtonText: 'Sí, eliminar',
    cancelButtonText: 'Cancelar'
  }).then(async (result) => {
    if (result.isConfirmed) {
      try {
        await remove(dbRef(db, `negocios/${currentUID}/movimientos_caja/${id}`));
        Swal.fire({ icon: 'success', title: 'Eliminado', showConfirmButton: false, timer: 1200 });
      } catch (e) {
        Swal.fire({ icon: 'error', title: 'Error al eliminar' });
      }
    }
  });
};

function comprimirLogo(archivo) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(archivo);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX = 350;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > MAX) { height = Math.round(height * (MAX / width)); width = MAX; }
        } else {
          if (height > MAX) { width = Math.round(width * (MAX / height)); height = MAX; }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        // Mantiene transparencia en PNG; si pesa mucho, comprime a JPEG
        let resultado = canvas.toDataURL('image/png');
        if (resultado.length > 350000) {
          resultado = canvas.toDataURL('image/jpeg', 0.82);
        }
        resolve(resultado);
      };
      img.onerror = reject;
    };
    reader.onerror = reject;
  });
}

const logoFile = document.getElementById('ajustes-logo-file');
if (logoFile) {
  logoFile.addEventListener('change', async function(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
      nuevoLogoBase64 = await comprimirLogo(file);
      const preview = document.getElementById('ajustes-logo-preview');
      if (preview) {
        preview.src = nuevoLogoBase64;
        preview.style.display = 'block';
      }
      const icon = document.getElementById('ajustes-logo-icon');
      if (icon) icon.style.display = 'none';
    } catch (err) {
      console.error('Error procesando el logo:', err);
      Swal.fire({ icon: 'error', title: 'Imagen no válida', text: 'Prueba con otro archivo PNG o JPG.', confirmButtonColor: '#e53935' });
    }
  });
}

const formAjustes = document.getElementById('form-ajustes');
if (formAjustes) {
  formAjustes.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!navigator.onLine) {
      Swal.fire({ icon: 'error', title: 'Sin conexión', text: 'No puedes guardar los ajustes sin internet.', confirmButtonColor: '#e53935' });
      return;
    }

    const btn = document.getElementById('btn-guardar-ajustes');
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Guardando...`;
    btn.disabled = true;

    try {
      const perfilUpdates = {
        nombre_comercial: document.getElementById('ajustes-nombre').value,
        documento: document.getElementById('ajustes-nit').value,
        propietario: document.getElementById('ajustes-propietario').value,
        telefono: document.getElementById('ajustes-telefono').value,
        direccion: document.getElementById('ajustes-direccion').value
      };

      if (nuevoLogoBase64) {
        perfilUpdates.logo = nuevoLogoBase64;
      }

      const legalUpdates = {
        prefijo_documento: document.getElementById('ajustes-prefijo').value,
        leyenda: document.getElementById('ajustes-leyenda').value
      };

      await update(dbRef(db, `negocios/${currentUID}/perfil`), perfilUpdates);
      await update(dbRef(db, `negocios/${currentUID}/configuracion_legal`), legalUpdates);

      nuevoLogoBase64 = null;
      if (logoFile) logoFile.value = '';

      Swal.fire({ icon: 'success', title: 'Ajustes Guardados', confirmButtonColor: '#10b981' });
    } catch (error) {
      console.error('Error guardando ajustes:', error);
      Swal.fire({ icon: 'error', title: 'Error', text: 'No se pudieron guardar los ajustes.', confirmButtonColor: '#e53935' });
    } finally {
      btn.innerHTML = `<i class="fas fa-save"></i> Guardar Cambios`;
      btn.disabled = false;
    }
  });
}

    const btn = document.getElementById('btn-guardar-ajustes');
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Guardando...`;
    btn.disabled = true;

    try {
      let logoFinal = document.getElementById('ajustes-logo-preview').src;
      if (logoFinal.includes(window.location.origin) && !document.getElementById('ajustes-logo-preview').dataset.nuevo) logoFinal = "";

      const perfilUpdates = {
        nombre_comercial: document.getElementById('ajustes-nombre').value,
        documento: document.getElementById('ajustes-nit').value,
        propietario: document.getElementById('ajustes-propietario').value,
        telefono: document.getElementById('ajustes-telefono').value,
        direccion: document.getElementById('ajustes-direccion').value
      };
      if (logoFinal && logoFinal.startsWith('data:image')) perfilUpdates.logo = logoFinal;

      const legalUpdates = {
        prefijo_documento: document.getElementById('ajustes-prefijo').value,
        leyenda: document.getElementById('ajustes-leyenda').value
      };

      await update(dbRef(db, `negocios/${currentUID}/perfil`), perfilUpdates);
      await update(dbRef(db, `negocios/${currentUID}/configuracion_legal`), legalUpdates);
      Swal.fire({ icon: 'success', title: 'Ajustes Guardados', confirmButtonColor: '#10b981' });
    } catch (error) {
      Swal.fire({ icon: 'error', title: 'Error', text: 'No se pudieron guardar los ajustes.', confirmButtonColor: '#e53935' });
    } finally {
      btn.innerHTML = `<i class="fas fa-save"></i> Guardar Cambios`;
      btn.disabled = false;
    }
  });
}

window.cerrarSesion = function(e) {
  if (e) e.preventDefault();
  Swal.fire({
    title: '¿Cerrar sesión?',
    icon: 'question',
    showCancelButton: true,
    confirmButtonColor: '#ef4444',
    cancelButtonColor: '#64748b',
    confirmButtonText: 'Sí, salir'
  }).then((result) => {
    if (result.isConfirmed) signOut(auth).then(() => window.location.replace('/'));
  });
};