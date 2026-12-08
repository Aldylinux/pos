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
let inventarioBase = {};
let miGrafica = null; 

setPersistence(auth, browserLocalPersistence).then(() => {
  onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUID = user.uid;
      initialLoad = false;
      const correoUsuarioSpan = document.getElementById('global-correo-usuario');
      if(correoUsuarioSpan) correoUsuarioSpan.textContent = user.email;
      
      cargarDatosCompletos();
      
    } else {
      if (!initialLoad) window.location.replace('/');
      else setTimeout(() => { if(!auth.currentUser) window.location.replace('/'); }, 1000);
    }
  });
}).catch(console.error);

// ==============================================================
// CARGA DE DATOS PRINCIPAL
// ==============================================================
function cargarDatosCompletos() {
  onValue(dbRef(db, `negocios/${currentUID}/perfil`), (snapshot) => {
    if (snapshot.exists()) {
      const perfil = snapshot.val();
      const tituloHeader = document.getElementById('global-nombre-negocio');
      if(tituloHeader) tituloHeader.textContent = perfil.nombre_comercial;
      
      const usuarioHeader = document.getElementById('global-nombre-usuario');
      if (usuarioHeader) {
          if(perfil.nombre_comercial.includes("TecnoAldy")) usuarioHeader.textContent = "Aldibier Rivera";
          else if(perfil.nombre_comercial.includes("Cell Shopping")) usuarioHeader.textContent = "Giovanny Ortegon";
          else usuarioHeader.textContent = perfil.propietario;
      }
      
      document.getElementById('ajustes-nombre').value = perfil.nombre_comercial || "";
      document.getElementById('ajustes-nit').value = perfil.documento || "";
      document.getElementById('ajustes-propietario').value = perfil.propietario || "";
      document.getElementById('ajustes-telefono').value = perfil.telefono || "";
      document.getElementById('ajustes-direccion').value = perfil.direccion || "";
      
      if(perfil.logo) {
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
      if (snapshot.exists()) inventarioBase = snapshot.val();
      else inventarioBase = {};
  });

  // CARGAMOS VENTAS E INGRESOS/EGRESOS AL MISMO TIEMPO
  const ventasRef = dbRef(db, `negocios/${currentUID}/historial`);
  const movRef = dbRef(db, `negocios/${currentUID}/movimientos_caja`);

  Promise.all([ get(ventasRef), get(movRef) ]).then(() => {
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
}

// ==============================================================
// LÓGICA DE FECHAS (AGREGADO "ESTA SEMANA" PARA GRÁFICA LIMPIA)
// ==============================================================
function obtenerLimitesDeFecha(filtro) {
    const ahora = new Date();
    let inicio, fin;

    if (filtro === 'esta_semana') {
        const d = new Date(ahora);
        const day = d.getDay();
        const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Ajusta al Lunes
        inicio = new Date(d.setDate(diff));
        inicio.setHours(0,0,0,0);
        
        fin = new Date(inicio);
        fin.setDate(inicio.getDate() + 6); // Hasta el Domingo
        fin.setHours(23,59,59,999);
    }
    else if (filtro === 'este_mes') {
        inicio = new Date(ahora.getFullYear(), ahora.getMonth(), 1);
        fin = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0, 23, 59, 59);
    } 
    else if (filtro === 'mes_anterior') {
        inicio = new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1);
        fin = new Date(ahora.getFullYear(), ahora.getMonth(), 0, 23, 59, 59);
    } 
    else if (filtro === 'este_año') {
        inicio = new Date(ahora.getFullYear(), 0, 1);
        fin = new Date(ahora.getFullYear(), 11, 31, 23, 59, 59);
    }
    return { inicio, fin };
}

// ==============================================================
// PESTAÑA 1: PROCESAR DASHBOARD (RESUMEN)
// ==============================================================
function procesarDashboard() {
  const selectFiltro = document.getElementById('filtro-periodo');
  if(!selectFiltro) return;
  const filtro = selectFiltro.value;
  const { inicio, fin } = obtenerLimitesDeFecha(filtro);
  
  let ventasTotales = 0;
  let gananciaNeta = 0;
  let cuentasPorCobrar = 0; 
  let cantidadProductosVendidos = 0;
  const resumenPorFecha = {};

  // 1. Sumar Ventas
  historialGlobal.forEach(venta => {
      if(!venta.fecha_filtro) return;
      const partesFecha = venta.fecha_filtro.split('-'); 
      const fechaVentaObj = new Date(partesFecha[0], partesFecha[1] - 1, partesFecha[2]);

      if (fechaVentaObj >= inicio && fechaVentaObj <= fin) {
          ventasTotales += venta.total_venta;
          
          if (venta.metodo_pago === 'Plataforma (Crédito)') {
              const saldoFaltante = venta.total_venta - (venta.cuota_inicial || 0);
              cuentasPorCobrar += saldoFaltante;
          }

          let costoTotalItems = 0;
          if (venta.items) {
              venta.items.forEach(item => {
                  cantidadProductosVendidos += item.cantidad;
                  let costoUnitario = 0;
                  if (inventarioBase[item.id] && inventarioBase[item.id].costo) {
                      costoUnitario = inventarioBase[item.id].costo;
                  }
                  costoTotalItems += (costoUnitario * item.cantidad);
              });
          }
          gananciaNeta += (venta.total_venta - costoTotalItems);

          const etiquetaDia = `${partesFecha[2]}/${partesFecha[1]}`;
          if(!resumenPorFecha[etiquetaDia]) resumenPorFecha[etiquetaDia] = 0;
          resumenPorFecha[etiquetaDia] += venta.total_venta;
      }
  });

  // 2. Afectar Ganancia Neta con los movimientos del Dashboard
  movimientosCaja.forEach(mov => {
      const fechaMovObj = new Date(mov.fecha);
      if (fechaMovObj >= inicio && fechaMovObj <= fin) {
          if(mov.tipo === 'egreso') gananciaNeta -= mov.valor;
          else if(mov.tipo === 'ingreso') gananciaNeta += mov.valor;
      }
  });

  document.getElementById('dash-ventas').textContent = formatearMoneda(ventasTotales);
  document.getElementById('dash-ganancia').textContent = formatearMoneda(gananciaNeta);
  document.getElementById('dash-creditos').textContent = formatearMoneda(cuentasPorCobrar);
  document.getElementById('dash-cant-prods').textContent = cantidadProductosVendidos;

  actualizarGrafica(resumenPorFecha, filtro);
}

// ==============================================================
// PESTAÑA 2: PROCESAR TABLA DE FLUJO DE CAJA (SEPARADA)
// ==============================================================
function procesarTablaFlujoCaja() {
  const selectFiltroCaja = document.getElementById('filtro-caja-periodo');
  if(!selectFiltroCaja) return;
  const filtro = selectFiltroCaja.value;
  const { inicio, fin } = obtenerLimitesDeFecha(filtro);

  const tbodyMovs = document.getElementById('tabla-movimientos');
  if(!tbodyMovs) return;
  
  tbodyMovs.innerHTML = '';
  let hayMovimientosEnMes = false;

  movimientosCaja.sort((a,b) => new Date(b.fecha) - new Date(a.fecha)).forEach(mov => {
      const fechaMovObj = new Date(mov.fecha);
      
      // Filtrar la tabla según el filtro exclusivo de la pestaña "Flujo de Caja"
      if (fechaMovObj >= inicio && fechaMovObj <= fin) {
          hayMovimientosEnMes = true;

          const tr = document.createElement('tr');
          const fechaLegible = new Date(mov.fecha).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
          const badgeClass = mov.tipo === 'egreso' ? 'egreso' : 'ingreso';
          const badgeText = mov.tipo === 'egreso' ? 'Egreso' : 'Ingreso';
          const signo = mov.tipo === 'egreso' ? '-' : '+';
          const color = mov.tipo === 'egreso' ? '#dc2626' : '#16a34a';

          tr.innerHTML = `
            <td>${fechaLegible}</td>
            <td><span class="badge-mov ${badgeClass}">${badgeText}</span></td>
            <td>${mov.concepto}</td>
            <td style="text-align: right; color: ${color}; font-weight: bold;">${signo} ${formatearMoneda(mov.valor)}</td>
            <td style="text-align: center;">
              <button onclick="eliminarMovimiento('${mov.id}')" style="background: none; border: none; color: #ef4444; cursor: pointer;" title="Eliminar"><i class="fas fa-trash-alt"></i></button>
            </td>
          `;
          tbodyMovs.appendChild(tr);
      }
  });

  if(!hayMovimientosEnMes) {
      tbodyMovs.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">No hay movimientos registrados en este periodo.</td></tr>`;
  }
}

// Eventos de Filtro independientes
const fPeriodo = document.getElementById('filtro-periodo');
if(fPeriodo) fPeriodo.addEventListener('change', procesarDashboard);

const fCaja = document.getElementById('filtro-caja-periodo');
if(fCaja) fCaja.addEventListener('change', procesarTablaFlujoCaja);


function actualizarGrafica(datosAgrupados, filtroTexto) {
    const canvas = document.getElementById('ventasChart');
    if(!canvas) return;
    const ctx = canvas.getContext('2d');
    
    const etiquetas = Object.keys(datosAgrupados).sort();
    const valores = etiquetas.map(k => datosAgrupados[k]);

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
                tooltip: { callbacks: { label: function(context) { return formatearMoneda(context.parsed.y); } } }
            },
            scales: {
                y: { beginAtZero: true, ticks: { callback: function(value) { return '$' + (value / 1000) + 'k'; } }, grid: { color: '#e2e8f0', drawBorder: false } },
                x: { grid: { display: false } }
            }
        }
    });
}

function formatearMoneda(valor) {
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(valor);
}

// ==============================================================
// LÓGICA DE REGISTRO DE MOVIMIENTOS (INGRESOS/EGRESOS)
// ==============================================================
window.abrirModalMovimiento = function() {
    document.getElementById('form-movimiento').reset();
    document.getElementById('modal-movimiento').style.display = 'flex';
}
window.cerrarModalMovimiento = function() {
    document.getElementById('modal-movimiento').style.display = 'none';
}

const inputValorMov = document.getElementById('mov-valor');
if (inputValorMov) {
    inputValorMov.addEventListener('input', function() {
        let val = this.value.replace(/\D/g, ''); 
        if(val) this.value = new Intl.NumberFormat('es-CO').format(val);
    });
}

const formMov = document.getElementById('form-movimiento');
if(formMov) {
    formMov.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        if (!navigator.onLine) {
            Swal.fire({ icon: 'error', title: 'Sin internet', text: 'No puedes guardar movimientos de caja sin conexión.', confirmButtonColor: '#e53935' });
            return;
        }

        const btn = document.getElementById('btn-guardar-mov');
        btn.textContent = "Guardando..."; btn.disabled = true;

        try {
            const tipo = document.querySelector('input[name="mov_tipo"]:checked').value;
            const concepto = document.getElementById('mov-concepto').value;
            const valor = Number(document.getElementById('mov-valor').value.replace(/\D/g, ''));
            const fechaActual = new Date().toISOString();

            const nuevoMovimiento = {
                tipo: tipo,
                concepto: concepto,
                valor: valor,
                fecha: fechaActual
            };

            await set(push(dbRef(db, `negocios/${currentUID}/movimientos_caja`)), nuevoMovimiento);
            cerrarModalMovimiento();
            Swal.fire({ icon: 'success', title: 'Movimiento Registrado', showConfirmButton: false, timer: 1500 });
        } catch(error) {
            Swal.fire({ icon: 'error', title: 'Error', text: 'No se pudo guardar el movimiento.', confirmButtonColor: '#ef4444' });
        } finally {
            btn.textContent = "Guardar"; btn.disabled = false;
        }
    });
}

window.eliminarMovimiento = function(id) {
    Swal.fire({
      title: '¿Eliminar movimiento?',
      text: "Esto afectará las ganancias del periodo.",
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
         } catch(e) {
             Swal.fire({ icon: 'error', title: 'Error al eliminar' });
         }
      }
    });
}

// ==============================================================
// FORMULARIO DE AJUSTES DEL NEGOCIO
// ==============================================================
const logoFile = document.getElementById('ajustes-logo-file');
if(logoFile) {
    logoFile.addEventListener('change', function(e) {
      const file = e.target.files[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = function(event) {
          const preview = document.getElementById('ajustes-logo-preview');
          if (preview) { preview.src = event.target.result; preview.style.display = 'block'; preview.dataset.nuevo = "true"; }
          const icon = document.getElementById('ajustes-logo-icon');
          if (icon) icon.style.display = 'none';
        }
        reader.readAsDataURL(file);
      }
    });
}

const formAjustes = document.getElementById('form-ajustes');
if(formAjustes) {
    formAjustes.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!navigator.onLine) {
            Swal.fire({ icon: 'error', title: 'Sin conexión', text: 'No puedes guardar los ajustes sin internet.', confirmButtonColor: '#e53935' });
            return;
        }

        const btn = document.getElementById('btn-guardar-ajustes');
        btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Guardando...`; btn.disabled = true;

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
            btn.innerHTML = `<i class="fas fa-save"></i> Guardar Cambios`; btn.disabled = false;
        }
    });
}

window.cerrarSesion = function(e) { 
  if(e) e.preventDefault(); 
  Swal.fire({ title: '¿Cerrar sesión?', icon: 'question', showCancelButton: true, confirmButtonColor: '#ef4444', cancelButtonColor: '#64748b', confirmButtonText: 'Sí, salir' }).then((result) => { if (result.isConfirmed) signOut(auth).then(() => window.location.replace('/')); });
}