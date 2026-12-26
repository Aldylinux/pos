import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getDatabase, ref, get, onValue, update, push, set, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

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

let comercioActivo = {};
let productosReales = []; 
let clientesReales = [];
let carrito = [];
let currentUID = null;
let initialLoad = true;
let totalGlobalVenta = 0;
let cuentaRegresivaInterval;
let aperturaCajaVerificada = false;

function obtenerFechaHoyCol() {
  const f = new Date();
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
}

function actualizarEstadoRed() {
  const isOnline = navigator.onLine;
  if (typeof window.setNetworkBadge === 'function') {
    window.setNetworkBadge(isOnline);
  }
  if (isOnline && currentUID) window.sincronizarVentasOffline();
}
window.addEventListener('online', actualizarEstadoRed);
window.addEventListener('offline', actualizarEstadoRed);
actualizarEstadoRed();

async function obtenerHoraServidor(uid) {
  const pingRef = ref(db, `negocios/${uid}/_ping_tiempo`);
  await set(pingRef, serverTimestamp());
  const snap = await get(pingRef);
  const horaServidor = snap.val();
  if (horaServidor) {
    localStorage.setItem('pos_ultima_hora_servidor', String(horaServidor));
  }
  return horaServidor;
}

setPersistence(auth, browserLocalPersistence).then(() => {
  onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUID = user.uid;
      initialLoad = false;
      
      const correoUsuarioSpan = document.getElementById('global-correo-usuario');
      if(correoUsuarioSpan) correoUsuarioSpan.textContent = user.email;

      cargarDesdeCacheLocal(); 
      cargarPerfilYProductos(); 
      cargarClientes();
      if (navigator.onLine) window.sincronizarVentasOffline();
    } else {
      if (!initialLoad) window.location.replace('/');
      else setTimeout(() => { if(!auth.currentUser) window.location.replace('/'); }, 1000);
    }
  });
}).catch(console.error);

function cargarDesdeCacheLocal() {
  const cachePerfil = localStorage.getItem('pos_perfil');
  if(cachePerfil) {
    comercioActivo = JSON.parse(cachePerfil);
    if(document.getElementById('global-nombre-negocio')) document.getElementById('global-nombre-negocio').textContent = comercioActivo.nombre;
    cargarVendedoresLocales();
  }

  const cacheInventario = localStorage.getItem('pos_inventario');
  if(cacheInventario) {
    productosReales = JSON.parse(cacheInventario);
    renderizarProductos();
  }
}

function cargarPerfilYProductos() {
  const negocioRef = ref(db, `negocios/${currentUID}`);
  get(negocioRef).then((snapshot) => {
    let perfilDatos = null;

    if (snapshot.exists()) {
      const data = snapshot.val();
      if (data.perfil) {
          perfilDatos = data.perfil;
          comercioActivo = {
            nombre: data.perfil.nombre_comercial || "",
            propietario: data.perfil.propietario || "",
            nit: data.perfil.documento || "",
            direccion: data.perfil.direccion || "",
            telefono: data.perfil.telefono || "",
            leyenda: (data.configuracion_legal && data.configuracion_legal.leyenda) ? data.configuracion_legal.leyenda : "",
            prefijo: (data.configuracion_legal && data.configuracion_legal.prefijo_documento) ? data.configuracion_legal.prefijo_documento : ""
          };
          
          localStorage.setItem('pos_perfil', JSON.stringify(comercioActivo));
          const nombreGlobalSpan = document.getElementById('global-nombre-negocio');
          if (nombreGlobalSpan) nombreGlobalSpan.textContent = comercioActivo.nombre || "Nuevo Comercio";
          cargarVendedoresLocales();
      }
    } else {
      const nombreGlobalSpan = document.getElementById('global-nombre-negocio');
      if (nombreGlobalSpan) nombreGlobalSpan.textContent = "Configurar Negocio";
    }

    verificarLicencia(perfilDatos);
  });

  const inventarioRef = ref(db, `negocios/${currentUID}/inventario`);
  onValue(inventarioRef, (snapshot) => {
    productosReales = []; 
    if (snapshot.exists()) {
      const productos = snapshot.val();
      for (const key in productos) {
        productosReales.push({ id: key, ...productos[key] });
      }
      localStorage.setItem('pos_inventario', JSON.stringify(productosReales));
    }
    renderizarProductos();
  });
}

// ======================== MOTOR DE LICENCIAS VIP (SAAS) ========================
async function verificarLicencia(perfilDatos) {
  const uid = currentUID || (auth.currentUser && auth.currentUser.uid);
  if (!uid) return;

  let serverTime;
  try {
    serverTime = await obtenerHoraServidor(uid);
  } catch (e) {
    const ultimaHora = Number(localStorage.getItem('pos_ultima_hora_servidor') || 0);
    serverTime = Math.max(Date.now(), ultimaHora);
  }

  const licenciaRef = ref(db, `negocios/${uid}/licencia`);
  onValue(licenciaRef, (licSnap) => { 
    const licencia = licSnap.val();
    
    get(ref(db, `negocios/${uid}/inventario`)).then(invSnap => {
      const numProductos = invSnap.exists() ? Object.keys(invSnap.val()).length : 0;
      get(ref(db, `negocios/${uid}/historial`)).then(histSnap => {
        const numVentas = histSnap.exists() ? Object.keys(histSnap.val()).length : 0;
        procesarEstadoLicencia(licencia, serverTime, numProductos, numVentas, perfilDatos);
      });
    });
  });
}

function procesarEstadoLicencia(licencia, serverTime, numProductos, numVentas, perfilDatos) {
  const modal = document.getElementById('modal-licencia');
  if (!modal) return;

  const btnCerrar = document.getElementById('btn-cerrar-licencia');
  const cajeroNombre = document.getElementById('lic-cajero-nombre');
  const warningBox = document.getElementById('lic-warning-box');
  const tituloAlerta = document.getElementById('lic-mensaje-alerta');
  const textoFecha = document.getElementById('lic-fecha-vencimiento');
  const paymentSection = document.getElementById('lic-payment-section');
  const footerAction = document.getElementById('lic-footer-action');
  const pruebaBox = document.getElementById('lic-prueba-box');
  const btnStatus = document.getElementById('lic-status-btn');
  const textoFelicitacion = document.getElementById('lic-felicitacion-texto');
  
  let vendedorNombre = "Usuario";
  const spanNombreGlobal = document.getElementById('global-nombre-usuario');
  if (spanNombreGlobal && spanNombreGlobal.textContent && spanNombreGlobal.textContent !== "Usuario...") {
      vendedorNombre = spanNombreGlobal.textContent.split(' ')[0];
  } else if (perfilDatos && perfilDatos.propietario) {
      vendedorNombre = perfilDatos.propietario.split(' ')[0];
  }
  
  if (cajeroNombre) {
      cajeroNombre.textContent = vendedorNombre.charAt(0).toUpperCase() + vendedorNombre.slice(1).toLowerCase();
  }
  
  if(document.getElementById('lic-stat-prods')) document.getElementById('lic-stat-prods').textContent = numProductos;

  if (!licencia) {
      textoFelicitacion.textContent = "Bienvenido a Premium POS. Comienza a controlar tu negocio hoy.";
      if(btnCerrar) btnCerrar.style.display = 'none';
      warningBox.style.display = 'none';
      paymentSection.style.display = 'none';
      footerAction.style.display = 'none';
      pruebaBox.style.display = 'block';
      
      const btnActivar = document.getElementById('btn-activar-prueba');
      const msgFaltanDatos = document.getElementById('lic-faltan-datos-msg');
      
      if (!perfilDatos || !perfilDatos.nombre_comercial || String(perfilDatos.nombre_comercial).trim() === "" || !perfilDatos.documento || String(perfilDatos.documento).trim() === "") {
          if (btnActivar) btnActivar.style.display = 'none';
          if (msgFaltanDatos) msgFaltanDatos.style.display = 'block';
      } else {
          if (btnActivar) btnActivar.style.display = 'block';
          if (msgFaltanDatos) msgFaltanDatos.style.display = 'none';
      }

      modal.style.display = 'flex';
      return;
  }

  // CÁLCULO DE TIEMPOS CORREGIDO
  const tiempoRestante = licencia.fecha_vencimiento - serverTime;
  const diasRestantes = tiempoRestante / (1000 * 60 * 60 * 24);
  
  const f = new Date(licencia.fecha_vencimiento);
  const opcionesMes = { month: 'long' };
  const mes = new Intl.DateTimeFormat('es-ES', opcionesMes).format(f);
  textoFecha.textContent = `${f.getDate()} de ${mes.charAt(0).toUpperCase() + mes.slice(1)} de ${f.getFullYear()}`;

  // 1. SI TIENE MÁS DE 1.5 DÍAS, O SI ESTÁ EN PRUEBA Y AÚN LE QUEDA TIEMPO: ¡OCULTAR MODAL!
  if (diasRestantes > 1.5 || (licencia.estado === 'prueba' && diasRestantes > 0)) {
      modal.style.display = 'none';
      verificarAperturaCajaHoy();
      return;
  }

  // 2. SI LA LICENCIA EXPIRÓ (<= 0)
  if (diasRestantes <= 0) {
      pruebaBox.style.display = 'none';
      warningBox.style.display = 'flex';
      paymentSection.style.display = 'flex';
      
      if (btnStatus) {
          btnStatus.className = 'lic-status-btn pending';
          btnStatus.innerHTML = '<i class="fas fa-hourglass-half"></i> Pendiente de pago...';
      }

      textoFelicitacion.textContent = "Gracias por tu excelente trabajo, pero tu periodo ha terminado.";
      tituloAlerta.textContent = "Tu licencia ha expirado";
      tituloAlerta.style.color = "#dc2626";
      
      if(btnCerrar) btnCerrar.style.display = 'none'; 
      footerAction.style.display = 'flex';
      modal.style.display = 'flex';
      
      iniciarCuentaRegresivaSoporte();
      return;
  }

  // 3. SI LA LICENCIA PAGA ESTÁ PRÓXIMA A VENCER (Entre 0 y 1.5 días)
  if (diasRestantes > 0 && diasRestantes <= 1.5) {
      pruebaBox.style.display = 'none';
      warningBox.style.display = 'flex';
      paymentSection.style.display = 'flex';
      
      if (btnStatus) {
          btnStatus.className = 'lic-status-btn pending';
          btnStatus.innerHTML = '<i class="fas fa-hourglass-half"></i> Pendiente de pago...';
      }

      textoFelicitacion.textContent = "Felicitaciones por el excelente trabajo que has realizado en tu negocio.";
      tituloAlerta.textContent = "Tu licencia está próxima a vencerse";
      tituloAlerta.style.color = "#dc2626";
      
      if(btnCerrar) btnCerrar.style.display = 'block'; 
      footerAction.style.display = 'none'; 
      modal.style.display = 'flex';
  }
}

window.activarPrueba = async function() {
  const user = auth.currentUser;
  if (!user) {
    if (window.Swal) Swal.fire({ icon: 'error', title: 'Oops...', text: 'Sesión no encontrada.', confirmButtonColor: '#0ea5e9' });
    else alert('Sesión no encontrada.');
    return;
  }
  
  try {
    const serverTime = await obtenerHoraServidor(user.uid);
    // 24 horas exactas = 1 día de prueba
    const unDiaMilisegundos = 24 * 60 * 60 * 1000;
    
    await set(ref(db, `negocios/${user.uid}/licencia`), {
      estado: 'prueba',
      fecha_vencimiento: serverTime + unDiaMilisegundos,
      valor_mensualidad: 20000
    });
    
    if (window.Swal) {
      Swal.fire({
        icon: 'success',
        title: '¡Prueba Activada!',
        text: 'Tu día de prueba ha comenzado. Prepárate para conocer el sistema.',
        confirmButtonColor: '#10b981'
      }).then(() => {
        // Ejecutamos el tour apenas cierra la alerta de éxito
        if(window.iniciarTour) window.iniciarTour();
      });
    } else {
      alert('Tu día de prueba ha comenzado.');
      if(window.iniciarTour) window.iniciarTour();
    }
  } catch (err) {
    if (window.Swal) Swal.fire({ icon: 'error', title: 'Error', text: `Error activando prueba: ${err.message}`, confirmButtonColor: '#0ea5e9' });
    else alert(`Error activando prueba: ${err.message}`);
  }
}

window.cerrarModalLicencia = function() {
   document.getElementById('modal-licencia').style.display = 'none';
   verificarAperturaCajaHoy();
}

function iniciarCuentaRegresivaSoporte() {
   const countdownText = document.getElementById('licencia-countdown');
   const btnSoporte = document.querySelector('.lic-support-btn');
   
   let tiempo = 180; 
   if (btnSoporte) btnSoporte.style.display = 'none'; 
   
   clearInterval(cuentaRegresivaInterval);
   cuentaRegresivaInterval = setInterval(() => {
       tiempo--;
       const minutos = Math.floor(tiempo / 60);
       const segundos = (tiempo % 60).toString().padStart(2, '0');
       if(countdownText) countdownText.textContent = `${minutos}:${segundos}`;
       
       if (tiempo <= 0) {
           clearInterval(cuentaRegresivaInterval);
           if(countdownText) countdownText.textContent = `0:00`;
           if(btnSoporte) {
               btnSoporte.style.display = 'flex';
               btnSoporte.animate([
                 { transform: 'scale(1)', boxShadow: 'none' },
                 { transform: 'scale(1.05)', boxShadow: '0 4px 15px rgba(37, 211, 102, 0.4)' },
                 { transform: 'scale(1)', boxShadow: 'none' }
               ], { duration: 1500, iterations: Infinity });
           }
       }
   }, 1000);
}

window.contactarSoporteLicencia = function() {
   const nombreNegocio = document.getElementById('global-nombre-negocio').textContent || 'Mi Negocio';
   const texto = `Hola Soporte (Aldibier), mi negocio es *${nombreNegocio}*. Ya realicé el pago de mi licencia mensual de $20.000 para que me activen el sistema por favor.`;
   window.open(`https://api.whatsapp.com/send?phone=573027364763&text=${encodeURIComponent(texto)}`, '_blank');
}

// RESTO DEL SISTEMA (Inventario, Ventas, Tirillas)
function cargarVendedoresLocales() {
  const selectVendedor = document.getElementById('pago-vendedor');
  if (!selectVendedor) return; 
  
  selectVendedor.innerHTML = '';
  let vendedores = [];
  
  if (comercioActivo.nombre && comercioActivo.nombre.includes("TecnoAldy")) {
    vendedores = ["ALDIBIER RIVERA", "DUBERNEY CARDONA", "ESTRELLA RIVERA"];
    document.getElementById('global-nombre-usuario').textContent = "Aldibier Rivera";
  } else if (comercioActivo.nombre && comercioActivo.nombre.includes("Cell Shopping")) {
    vendedores = ["GIOVANNY ORTEGON", "LADIANNYS VILLEGAS"];
    document.getElementById('global-nombre-usuario').textContent = "Giovanny Ortegon";
  } else if(comercioActivo.propietario) {
    vendedores = [comercioActivo.propietario.toUpperCase()];
    document.getElementById('global-nombre-usuario').textContent = comercioActivo.propietario;
  }

  vendedores.forEach(v => {
    const opt = document.createElement('option');
    opt.value = v;
    opt.textContent = v;
    selectVendedor.appendChild(opt);
  });
}

document.getElementById('buscador').addEventListener('input', renderizarProductos);
document.getElementById('filtro-categoria').addEventListener('change', renderizarProductos);

function renderizarProductos() {
  const grid = document.getElementById('grid-productos');
  if (!grid) return;
  
  grid.innerHTML = '';
  const buscadorElem = document.getElementById('buscador');
  const filtroElem = document.getElementById('filtro-categoria');
  
  const textoBusqueda = buscadorElem ? buscadorElem.value.toLowerCase() : '';
  const categoriaFiltro = filtroElem ? filtroElem.value : 'Todos';

  let productosFiltrados = productosReales.filter(prod => {
    const coincideTexto = prod.nombre.toLowerCase().includes(textoBusqueda) || (prod.codigo && prod.codigo.toLowerCase().includes(textoBusqueda));
    const coincideCategoria = categoriaFiltro === "Todos" || prod.categoria === categoriaFiltro;
    return coincideTexto && coincideCategoria;
  });

  productosFiltrados.sort((a, b) => {
    const favA = a.favorito ? 1 : 0;
    const favB = b.favorito ? 1 : 0;
    if (favA !== favB) return favB - favA; 
    return a.nombre.localeCompare(b.nombre);
  });

  if (productosFiltrados.length === 0) {
    grid.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); padding: 40px;">No se encontraron productos.</div>`;
    return;
  }

  productosFiltrados.forEach(prod => {
    const card = document.createElement('div');
    card.className = 'product-card';
    card.onclick = () => window.agregarAlCarrito(prod.id);
    
    const imgHTML = prod.imagen ? `<img src="${prod.imagen}">` : `<div class="product-image-placeholder"><i class="fas fa-image"></i></div>`;
    const stockStatus = prod.stock <= 5 ? `<div style="font-size: 10px; color: #e53935; margin-top: 5px;"><i class="fas fa-exclamation-triangle"></i> Quedan ${prod.stock}</div>` : '';
    const isFav = prod.favorito ? 'active' : '';
    const starIcon = prod.favorito ? 'fas fa-star' : 'far fa-star';
    
    card.innerHTML = `
      <div class="prod-sku-badge">${prod.codigo}</div>
      <div class="prod-star-badge ${isFav}" onclick="window.toggleFavorito(event, '${prod.id}', ${!!prod.favorito})" title="Marcar como favorito">
        <i class="${starIcon}"></i>
      </div>
      <div class="product-image-container">${imgHTML}</div>
      <div class="product-title">${prod.nombre}</div>
      ${stockStatus}
      <div class="product-price">${formatearMoneda(prod.precio)}</div>
    `;
    grid.appendChild(card);
  });
}

window.toggleFavorito = async function(event, id, estadoActual) {
  event.stopPropagation(); 
  if(!navigator.onLine) {
    if (window.Swal) Swal.fire({ icon: 'warning', title: 'Sin conexión', text: 'Conéctate a internet para cambiar favoritos.', confirmButtonColor: '#f59e0b' });
    else alert('Conéctate a internet para cambiar favoritos.');
    return;
  }
  try {
    const updates = {};
    updates[`negocios/${currentUID}/inventario/${id}/favorito`] = !estadoActual;
    await update(ref(db), updates);
  } catch (error) { console.error(error); }
}

function cargarClientes() {
  const clientesRef = ref(db, `negocios/${currentUID}/clientes`);
  onValue(clientesRef, (snapshot) => {
    clientesReales = [];
    if (snapshot.exists()) {
      const data = snapshot.val();
      for (const key in data) {
        clientesReales.push({ id: key, ...data[key] });
      }
      localStorage.setItem('pos_clientes', JSON.stringify(clientesReales));
    }
    renderizarOpcionesClientes();
  });
}

function renderizarOpcionesClientes() {
    const selectCliente = document.getElementById('cliente-venta');
    if (!selectCliente) return;
    
    selectCliente.innerHTML = `<option value="Consumidor final">Consumidor final (222222222222)</option>`;
    clientesReales.forEach(cli => {
        const nombreCompleto = `${cli.nombre1} ${cli.apellido}`.trim();
        const option = document.createElement('option');
        option.value = `${nombreCompleto} (${cli.documento})`;
        option.textContent = `${nombreCompleto} - ${cli.documento}`;
        selectCliente.appendChild(option);
    });
}

window.abrirModalCliente = function() {
  document.getElementById('form-cliente').reset();
  document.getElementById('modal-cliente').style.display = 'flex';
}
window.cerrarModalCliente = function() { 
  document.getElementById('modal-cliente').style.display = 'none'; 
}

const formCliente = document.getElementById('form-cliente');
if (formCliente) {
  formCliente.addEventListener('submit', async (e) => {
    e.preventDefault();
    if(!navigator.onLine) {
      if (window.Swal) Swal.fire({ icon: 'warning', title: 'Sin conexión', text: 'Debes tener internet para guardar un nuevo cliente en la base de datos.', confirmButtonColor: '#f59e0b' });
      else alert('Debes tener internet para guardar un nuevo cliente en la base de datos.');
      return;
    }
    
    const btn = document.getElementById('btn-guardar-cliente');
    btn.textContent = "Guardando..."; btn.disabled = true;
    try {
      const nuevoCliente = {
        tipo_doc: document.getElementById('cli-tipo-doc').value,
        documento: document.getElementById('cli-doc').value,
        nombre1: document.getElementById('cli-nombre1').value,
        nombre2: document.getElementById('cli-nombre2').value || "",
        apellido: document.getElementById('cli-apellido').value,
        telefono: document.getElementById('cli-tel').value,
        correo: document.getElementById('cli-correo').value || "",
        ciudad: document.getElementById('cli-ciudad').value || ""
      };
      await push(ref(db, `negocios/${currentUID}/clientes`), nuevoCliente);
      window.cerrarModalCliente();
      if (window.Swal) {
        Swal.fire({
          icon: 'success',
          title: '¡Cliente Guardado!',
          showConfirmButton: false,
          timer: 1500
        });
      } else {
        alert('¡Cliente Guardado!');
      }
    } catch (error) { 
      console.error(error); 
      if (window.Swal) Swal.fire({ icon: 'error', title: 'Error', text: 'Error al guardar cliente.', confirmButtonColor: '#0ea5e9' });
      else alert('Error al guardar cliente.');
    } 
    finally { btn.textContent = "Guardar Cliente"; btn.disabled = false; }
  });
}

window.agregarAlCarrito = function(id) {
  const producto = productosReales.find(p => p.id === id);
  if (!producto) return;
  const itemEnCarrito = carrito.find(item => item.id === id);
  
  if ((itemEnCarrito ? itemEnCarrito.cantidad : 0) + 1 > producto.stock) {
    if (window.Swal) Swal.fire({ icon: 'info', title: 'Stock Límite', text: `Solo quedan ${producto.stock} unidades de este producto.`, confirmButtonColor: '#0ea5e9' });
    else alert(`Solo quedan ${producto.stock} unidades de este producto.`);
    return;
  }
  if (itemEnCarrito) {
    itemEnCarrito.cantidad++;
  } else {
    carrito.push({ 
      ...producto, 
      cantidad: 1, 
      precioBase: producto.precio, 
      descuento: 0, 
      precioFinal: producto.precio, 
      observacion: '' 
    });
  }
  actualizarCarritoHTML();
}

window.modificarCantidad = function(id, cambio) {
  const index = carrito.findIndex(item => item.id === id);
  if (index !== -1) {
    const productoBase = productosReales.find(p => p.id === id);
    if (cambio > 0 && carrito[index].cantidad + cambio > productoBase.stock) {
      if (window.Swal) Swal.fire({ icon: 'info', title: 'Stock Límite', text: 'Stock máximo alcanzado.', confirmButtonColor: '#0ea5e9' });
      else alert('Stock máximo alcanzado.');
      return;
    }
    carrito[index].cantidad += cambio;
    if (carrito[index].cantidad <= 0) carrito.splice(index, 1);
    actualizarCarritoHTML();
  }
}

window.vaciarCarrito = function() { 
  carrito = []; 
  actualizarCarritoHTML(); 
}

function formatearMoneda(valor) {
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(valor);
}

function actualizarCarritoHTML() {
  const lista = document.getElementById('lista-carrito');
  const btnVenderMain = document.getElementById('btn-vender-main');
  const spanTotalArticulos = document.getElementById('total-articulos');
  const mobileBadge = document.getElementById('mobile-cart-badge');

  if (!lista) return;

  if (carrito.length === 0) {
    lista.innerHTML = `<div class="empty-cart"><i class="fas fa-shopping-basket"></i><p>Aquí verás los productos que elijas en tu próxima venta</p></div>`;
    if (btnVenderMain) {
      btnVenderMain.innerHTML = `<span>Vender</span><span id="gran-total">$0</span>`;
      btnVenderMain.classList.add('inactivo');
      btnVenderMain.disabled = true;
    }
    if (spanTotalArticulos) spanTotalArticulos.textContent = "0 Productos";
    if (mobileBadge) mobileBadge.style.display = 'none';
    
    totalGlobalVenta = 0;
    return;
  }

  if (btnVenderMain) {
    btnVenderMain.classList.remove('inactivo');
    btnVenderMain.disabled = false;
  }

  lista.innerHTML = '';
  totalGlobalVenta = 0; 
  let articulos = 0;
  
  carrito.forEach(item => {
    const subtotal = item.precioFinal * item.cantidad; 
    totalGlobalVenta += subtotal;
    articulos += item.cantidad;
    
    const obsHTML = item.observacion ? `<div class="item-obs">${item.observacion}</div>` : '';
    const originalPriceHTML = (item.precioFinal < item.precioBase) ? `<span style="text-decoration: line-through; color: #a0aec0; font-size: 11px; margin-right: 5px;">${formatearMoneda(item.precioBase)}</span>` : '';

    const div = document.createElement('div');
    div.className = 'cart-item';
    div.innerHTML = `
      <div class="item-info" onclick="window.abrirModalEditarItem('${item.id}')">
        <div class="item-title">${item.nombre}</div>
        <div class="item-price">${originalPriceHTML} ${formatearMoneda(item.precioFinal)}</div>
        ${obsHTML}
      </div>
      <div class="item-controls">
        <button class="qty-btn" onclick="window.modificarCantidad('${item.id}', -1)">-</button>
        <span>${item.cantidad}</span>
        <button class="qty-btn" onclick="window.modificarCantidad('${item.id}', 1)">+</button>
      </div>
    `;
    lista.appendChild(div);
  });
  
  if (btnVenderMain) btnVenderMain.innerHTML = `<span>Vender</span><span id="gran-total">${formatearMoneda(totalGlobalVenta)}</span>`;
  if (spanTotalArticulos) spanTotalArticulos.textContent = `${articulos} Producto(s)`;
  if (mobileBadge) {
    mobileBadge.textContent = articulos;
    mobileBadge.style.display = 'inline-block';
  }
}

window.abrirModalEditarItem = function(id) {
  const item = carrito.find(i => i.id === id);
  if (!item) return;
  document.getElementById('edit-item-id').value = item.id;
  document.getElementById('edit-item-cat').textContent = item.categoria;
  document.getElementById('edit-item-nombre').textContent = item.nombre;
  
  const imgBox = document.getElementById('edit-item-img');
  imgBox.innerHTML = item.imagen ? `<img src="${item.imagen}" style="width:100%; height:100%; object-fit:cover;">` : `<i class="fas fa-box" style="color:var(--text-muted);"></i>`;

  document.getElementById('edit-item-precio-base').value = new Intl.NumberFormat('es-CO').format(item.precioBase);
  document.getElementById('edit-item-precio-final').value = new Intl.NumberFormat('es-CO').format(item.precioFinal);
  document.getElementById('edit-item-cantidad').value = item.cantidad;
  document.getElementById('edit-item-descuento').value = item.descuento;
  document.getElementById('edit-item-observacion').value = item.observacion;
  calcularTotalEdicion(); document.getElementById('modal-editar-item').style.display = 'flex';
}

window.cerrarModalEditarItem = function() { 
  document.getElementById('modal-editar-item').style.display = 'none'; 
}

window.eliminarItemTotalmente = function() {
  carrito = carrito.filter(i => i.id !== document.getElementById('edit-item-id').value);
  window.cerrarModalEditarItem(); actualizarCarritoHTML();
}

function calcularTotalEdicion(desdeFinal = false) {
  let base = Number(document.getElementById('edit-item-precio-base').value.replace(/\D/g, '')) || 0;
  let final = Number(document.getElementById('edit-item-precio-final').value.replace(/\D/g, '')) || 0;
  let descuento = Number(document.getElementById('edit-item-descuento').value) || 0;
  let cantidad = Number(document.getElementById('edit-item-cantidad').value) || 1;

  if (desdeFinal) {
    if (base > 0) descuento = Math.round(((base - final) / base) * 100); else descuento = 0;
    document.getElementById('edit-item-descuento').value = descuento;
  } else {
    final = Math.round(base - (base * (descuento / 100)));
    document.getElementById('edit-item-precio-final').value = new Intl.NumberFormat('es-CO').format(final);
  }
  document.getElementById('edit-item-total-display').textContent = formatearMoneda(final * cantidad);
}

const editPrecioBase = document.getElementById('edit-item-precio-base');
if (editPrecioBase) editPrecioBase.addEventListener('input', function() { let val = this.value.replace(/\D/g, ''); if(val) this.value = new Intl.NumberFormat('es-CO').format(val); calcularTotalEdicion(false); });

const editDescuento = document.getElementById('edit-item-descuento');
if (editDescuento) editDescuento.addEventListener('input', () => calcularTotalEdicion(false));

const editCantidad = document.getElementById('edit-item-cantidad');
if (editCantidad) editCantidad.addEventListener('input', () => calcularTotalEdicion(false));

const editPrecioFinal = document.getElementById('edit-item-precio-final');
if (editPrecioFinal) editPrecioFinal.addEventListener('input', function() { let val = this.value.replace(/\D/g, ''); if(val) this.value = new Intl.NumberFormat('es-CO').format(val); calcularTotalEdicion(true); });

const formEditarItem = document.getElementById('form-editar-item');
if (formEditarItem) {
  formEditarItem.addEventListener('submit', function(e) {
    e.preventDefault();
    const id = document.getElementById('edit-item-id').value;
    const index = carrito.findIndex(i => i.id === id);
    if (index !== -1) {
      const productoBase = productosReales.find(p => p.id === id);
      const nuevaCant = Number(document.getElementById('edit-item-cantidad').value) || 1;
      if (nuevaCant > productoBase.stock) {
          if (window.Swal) Swal.fire({ icon: 'info', title: 'Stock Límite', text: 'Stock máximo alcanzado.', confirmButtonColor: '#0ea5e9' });
          else alert('Stock máximo alcanzado.');
          return;
      }
      
      carrito[index].precioBase = Number(document.getElementById('edit-item-precio-base').value.replace(/\D/g, '')) || 0;
      carrito[index].precioFinal = Number(document.getElementById('edit-item-precio-final').value.replace(/\D/g, '')) || 0;
      carrito[index].descuento = Number(document.getElementById('edit-item-descuento').value) || 0;
      carrito[index].cantidad = nuevaCant;
      carrito[index].observacion = document.getElementById('edit-item-observacion').value;
      
      window.cerrarModalEditarItem(); actualizarCarritoHTML();
    }
  });
}

window.insertarObs = function(texto) { 
  document.getElementById('pago-observaciones').value = texto; 
}

window.toggleCreditFields = function() {
  const metodoSelect = document.getElementById('metodo-pago-venta');
  const creditSection = document.getElementById('credit-section');
  const fiadoSection = document.getElementById('fiado-section');
  if (!metodoSelect) return;

  if (creditSection) {
    if (metodoSelect.value === 'Plataforma (Crédito)') creditSection.classList.add('active');
    else {
      creditSection.classList.remove('active');
      document.getElementById('cuota-inicial').value = '';
      document.getElementById('abono-plataforma').value = '';
    }
  }

  if (fiadoSection) {
    if (metodoSelect.value === 'Fiado') {
      fiadoSection.style.display = 'block';
    } else {
      fiadoSection.style.display = 'none';
      const fiadoInput = document.getElementById('fiado-abono-inicial');
      if (fiadoInput) fiadoInput.value = '';
    }
  }
}

const camposCredito = ['cuota-inicial', 'abono-plataforma', 'fiado-abono-inicial'];
camposCredito.forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('input', function() { let val = this.value.replace(/\D/g, ''); if(val) this.value = new Intl.NumberFormat('es-CO').format(val); }); 
});

window.abrirModalPago = function() {
  if (carrito.length === 0) return;
  document.getElementById('pago-total-grande').textContent = formatearMoneda(totalGlobalVenta);
  document.getElementById('pago-por-cobrar').textContent = formatearMoneda(totalGlobalVenta);
  document.getElementById('pago-efectivo-recibido').value = '';
  document.getElementById('pago-cambio-texto').textContent = '';
  document.getElementById('pago-observaciones').value = '';
  
  const contenedorOpciones = document.getElementById('contenedor-opciones-rapidas');
  contenedorOpciones.innerHTML = '';
  const opciones = [ totalGlobalVenta, Math.ceil(totalGlobalVenta / 10000) * 10000, Math.ceil(totalGlobalVenta / 50000) * 50000 ];
  const opcionesUnicas = [...new Set(opciones)].sort((a,b) => a-b);
  
  opcionesUnicas.forEach(val => {
    const btn = document.createElement('button'); btn.className = 'btn-opcion-rapida'; btn.textContent = formatearMoneda(val);
    btn.onclick = () => { document.getElementById('pago-efectivo-recibido').value = new Intl.NumberFormat('es-CO').format(val); calcularCambio(); };
    contenedorOpciones.appendChild(btn);
  });
  document.getElementById('modal-pago').style.display = 'flex';
}

window.cerrarModalPago = function() { 
  document.getElementById('modal-pago').style.display = 'none'; 
}

function calcularCambio() {
  const recibidoStr = document.getElementById('pago-efectivo-recibido').value.replace(/\D/g, '');
  const recibido = Number(recibidoStr);
  const campoCambio = document.getElementById('pago-cambio-texto');
  if (recibido >= totalGlobalVenta) {
    campoCambio.textContent = `Cambio: ${formatearMoneda(recibido - totalGlobalVenta)}`; campoCambio.style.color = '#10b981';
  } else {
    campoCambio.textContent = `Falta: ${formatearMoneda(totalGlobalVenta - recibido)}`; campoCambio.style.color = '#e53935';
  }
}

const pagoEfectivoRecibido = document.getElementById('pago-efectivo-recibido');
if (pagoEfectivoRecibido) {
  pagoEfectivoRecibido.addEventListener('input', function() { let val = this.value.replace(/\D/g, ''); if(val) { this.value = new Intl.NumberFormat('es-CO').format(val); calcularCambio(); } else { document.getElementById('pago-cambio-texto').textContent = ''; } });
}

function convertirTitulo(str) {
  if (!str) return '';
  return str.toLowerCase().split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

// ======================== PROCESAR COBRO ========================
window.procesarCobro = async function() {
  const metodoPago = document.getElementById('metodo-pago-venta').value;
  const clienteFinal = document.getElementById('cliente-venta').value;
  const vendedor = document.getElementById('pago-vendedor').value;
  const observaciones = document.getElementById('pago-observaciones').value;

  // Evitar fiados anónimos sin cliente ni nombre en observaciones
  if (metodoPago === 'Fiado' && clienteFinal === 'Consumidor final' && observaciones.trim() === '') {
    if (window.Swal) {
      Swal.fire({
        icon: 'warning',
        title: 'Falta el nombre del cliente',
        text: 'Para registrar un Fiado, selecciona un cliente en la lista o escribe su nombre en Observaciones.',
        confirmButtonColor: '#ea580c'
      });
    } else {
      alert('Para registrar un Fiado, selecciona un cliente o escribe su nombre en Observaciones.');
    }
    return;
  }

  let cuotaInicial = 0;
  let abonoPlataforma = 0;
  let abonoInicialFiado = 0;
  let saldoPendienteFiado = 0;

  if (metodoPago === 'Plataforma (Crédito)') {
    cuotaInicial = Number(document.getElementById('cuota-inicial').value.replace(/\D/g, '')) || 0;
    abonoPlataforma = Number(document.getElementById('abono-plataforma').value.replace(/\D/g, '')) || 0;
  } else if (metodoPago === 'Fiado') {
    const fiadoEl = document.getElementById('fiado-abono-inicial');
    abonoInicialFiado = fiadoEl ? (Number(fiadoEl.value.replace(/\D/g, '')) || 0) : 0;
    if (abonoInicialFiado > totalGlobalVenta) abonoInicialFiado = totalGlobalVenta;
    saldoPendienteFiado = totalGlobalVenta - abonoInicialFiado;
  }

  const numComprobante = Math.floor(Math.random() * 10000) + 1; 
  let htmlItems = '';
  let itemsVenta = []; 
  
  carrito.forEach(item => {
    const subtotal = item.precioFinal * item.cantidad; 
    const prodRef = productosReales.find(p => p.id === item.id);
    const costoUnitario = prodRef ? (Number(prodRef.costo) || 0) : (Number(item.costo) || 0);

    itemsVenta.push({
      id: item.id,
      nombre: item.nombre,
      cantidad: item.cantidad,
      costo_unitario: costoUnitario,
      precio_unitario: item.precioFinal,
      subtotal: subtotal,
      observacion: item.observacion
    });
    
    if(prodRef) prodRef.stock -= item.cantidad;

    const obsImpresion = item.observacion ? `<br><span style="font-size:9px; color:#555;">${item.observacion}</span>` : '';
    htmlItems += `<tr><td style="padding: 3px 0; vertical-align: top;">${item.cantidad}x</td><td style="padding: 3px 0; padding-left: 3px;">${item.nombre} ${obsImpresion}</td><td style="text-align: right; padding: 3px 0; vertical-align: top;">${formatearMoneda(subtotal)}</td></tr>`;
  });

  localStorage.setItem('pos_inventario', JSON.stringify(productosReales));
  renderizarProductos();

  const fechaObj = new Date();
  const fechaCompleta = fechaObj.toLocaleString('es-CO');
  // Fecha local de Colombia (evita que después de las 7 PM pase al día siguiente)
  const anio = fechaObj.getFullYear();
  const mes = String(fechaObj.getMonth() + 1).padStart(2, '0');
  const dia = String(fechaObj.getDate()).padStart(2, '0');
  const fechaFiltro = `${anio}-${mes}-${dia}`;

  const comprobanteCompleto = `${comercioActivo.prefijo || 'POS'}-${numComprobante}`;

  let totalAContabilizar = totalGlobalVenta;
  if (metodoPago === 'Plataforma (Crédito)') totalAContabilizar = cuotaInicial;
  if (metodoPago === 'Fiado') totalAContabilizar = abonoInicialFiado;

  let infoCreditoTicket = '';
  if (metodoPago === 'Plataforma (Crédito)') {
    infoCreditoTicket = `<div style="font-size: 11px; margin-top: 10px; border-top: 1px dashed #000; padding-top: 5px;"><strong>Detalle del Crédito:</strong><br>Cuota Inicial: ${formatearMoneda(cuotaInicial)}<br>Saldo Pendiente: ${formatearMoneda(totalGlobalVenta - cuotaInicial)}</div>`;
  } else if (metodoPago === 'Fiado') {
    infoCreditoTicket = `<div style="font-size: 11px; margin-top: 10px; border-top: 1px dashed #000; padding-top: 5px;"><strong>Cuenta en Fiado:</strong><br>Abono Inicial: ${formatearMoneda(abonoInicialFiado)}<br><strong>Saldo Pendiente: ${formatearMoneda(saldoPendienteFiado)}</strong></div>`;
  }
  
  const obsTicket = observaciones ? `
    <div style="font-size: 11px; margin-top: 10px; border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 5px 0;">
      <strong>Observaciones:</strong><br>
      <span style="font-style: italic;">${observaciones}</span>
    </div>` : '';

  const nombreMostrarCliente = (metodoPago === 'Fiado' && clienteFinal === 'Consumidor final' && observaciones.trim() !== '')
    ? observaciones.trim()
    : clienteFinal.split(' (')[0];

  const firmaVendedor = convertirTitulo(vendedor);
  const firmaCliente = convertirTitulo(nombreMostrarCliente);
  
  const firmasTicket = `
    <div style="display: flex; justify-content: space-between; margin-top: 40px; font-size: 10px; text-align: center;">
      <div style="width: 45%;">
        <div style="font-family: 'Great Vibes', cursive; font-size: 20px; line-height: 1; transform: rotate(-5deg); min-height: 25px; display: flex; align-items: flex-end; justify-content: center; text-transform: capitalize;">${firmaVendedor}</div>
        <div style="border-top: 1px solid #000; padding-top: 3px;">Firma Vendedor</div>
      </div>
      <div style="width: 45%;">
        <div style="font-family: 'Great Vibes', cursive; font-size: 20px; line-height: 1; transform: rotate(-5deg); min-height: 25px; display: flex; align-items: flex-end; justify-content: center; text-transform: capitalize;">${firmaCliente}</div>
        <div style="border-top: 1px solid #000; padding-top: 3px;">Firma Cliente</div>
      </div>
    </div>
  `;

  const contenidoTiquete = `
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <title>Tirilla ${comprobanteCompleto}</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Great+Vibes&display=swap');
        body { margin: 0; padding: 0; display: flex; justify-content: center; background: #fff; }
        .ticket { font-family: 'Courier New', Courier, monospace; width: 72mm; padding: 2mm; color: #000; }
      </style>
    </head>
    <body>
      <div class="ticket">
        <div style="text-align: center;">
          <h2 style="margin:0; font-size: 16px;">${comercioActivo.nombre}</h2>
          <p style="margin: 4px 0; font-size: 11px;">Prop: ${comercioActivo.propietario}<br>NIT/CC: ${comercioActivo.nit}<br>${comercioActivo.direccion}<br>Tel: ${comercioActivo.telefono}</p>
          <p style="margin: 10px 0; border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 5px 0;"><strong>COMPROBANTE DE VENTA</strong><br>No. ${comprobanteCompleto}<br>Fecha: ${fechaCompleta}<br>Cajero: ${vendedor}</p>
        </div>
        <div style="font-size: 11px; margin-bottom: 10px;"><strong>Cliente:</strong> ${nombreMostrarCliente}<br><strong>Pago:</strong> ${metodoPago}</div>
        <table style="width: 100%; font-size: 11px; text-align: left; border-collapse: collapse;">${htmlItems}</table>
        <p style="margin: 10px 0; border-top: 1px dashed #000; padding-top: 5px; font-size: 14px; text-align: right;"><strong>TOTAL: ${formatearMoneda(totalGlobalVenta)}</strong></p>
        ${infoCreditoTicket} 
        ${obsTicket}
        ${firmasTicket}
        <p style="font-size: 9px; margin-top: 25px; text-align: center; line-height: 1.2;">${comercioActivo.leyenda}<br><br>* Documento Soporte en adquisiciones a sujetos no obligados a expedir factura *</p>
      </div>
    </body>
    </html>
  `;

  const registroVenta = {
    comprobante: comprobanteCompleto,
    fecha_hora: fechaCompleta,
    fecha_filtro: fechaFiltro,
    cliente: (metodoPago === 'Fiado' && clienteFinal === 'Consumidor final') ? nombreMostrarCliente : clienteFinal,
    vendedor: vendedor,
    metodo_pago: metodoPago,
    total_venta: totalGlobalVenta,
    cuota_inicial: cuotaInicial,
    abono_plataforma: abonoPlataforma,
    total: totalAContabilizar,
    observaciones: observaciones,
    items: itemsVenta,
    html_tiquete: contenidoTiquete
  };

  if (metodoPago === 'Fiado') {
    registroVenta.total_abonado = abonoInicialFiado;
    registroVenta.saldo_pendiente = saldoPendienteFiado;
    registroVenta.estado_fiado = saldoPendienteFiado <= 0 ? 'pagado' : 'pendiente';
    registroVenta.abonos = abonoInicialFiado > 0
      ? [{ fecha: fechaObj.toISOString(), monto: abonoInicialFiado, nota: 'Abono inicial al fiar' }]
      : [];
  }

  // 1. PRIMERO GUARDAMOS EN FIREBASE (o cola offline)
  const carritoCopia = [...carrito];
  if (navigator.onLine) {
    try {
      const updates = {};
      carritoCopia.forEach(item => {
        const prodBase = productosReales.find(p => p.id === item.id);
        if (prodBase) updates[`negocios/${currentUID}/inventario/${item.id}/stock`] = prodBase.stock;
      });
      await update(ref(db), updates);
      await set(push(ref(db, `negocios/${currentUID}/historial`)), registroVenta);
    } catch (error) { 
      guardarVentaOffline(registroVenta, carritoCopia);
    }
  } else {
    guardarVentaOffline(registroVenta, carritoCopia);
  }

  // 2. DESPUÉS INTENTAMOS IMPRIMIR SIN BLOQUEAR EL SISTEMA
  try {
    const ventanaImpresion = window.open('', '_blank', 'width=300,height=500');
    if (ventanaImpresion) {
      ventanaImpresion.document.write(contenidoTiquete);
      ventanaImpresion.document.close();
      setTimeout(() => { ventanaImpresion.print(); ventanaImpresion.close(); }, 800);
    }
  } catch (err) {
    console.warn("Ventana de impresión bloqueada:", err);
  }

  // 3. LIMPIAR CARRITO Y RESTAURAR MÉTODO DE PAGO
  window.vaciarCarrito();
  window.cerrarModalPago();
  document.getElementById('cuota-inicial').value = '';
  document.getElementById('abono-plataforma').value = '';
  const fiadoEl = document.getElementById('fiado-abono-inicial');
  if (fiadoEl) fiadoEl.value = '';
  document.getElementById('metodo-pago-venta').value = 'Efectivo';
  window.toggleCreditFields();
}

function guardarVentaOffline(venta, carritoActual) {
  let cola = JSON.parse(localStorage.getItem('pos_ventas_offline') || '[]');
  cola.push({ venta, carritoActual });
  localStorage.setItem('pos_ventas_offline', JSON.stringify(cola));
  if (window.Swal) {
    Swal.fire({
      icon: 'warning',
      title: 'Sin conexión',
      text: 'Venta guardada localmente. Se sincronizará automáticamente cuando vuelva el internet.',
      confirmButtonColor: '#f59e0b'
    });
  } else {
    alert('Venta guardada localmente. Se sincronizará cuando vuelva el internet.');
  }
}

window.sincronizarVentasOffline = async function() {
  let cola = JSON.parse(localStorage.getItem('pos_ventas_offline') || '[]');
  if(cola.length === 0) return;

  cola.forEach(async (registro) => {
    try {
      await set(push(ref(db, `negocios/${currentUID}/historial`)), registro.venta);
      const updates = {};
      registro.carritoActual.forEach(item => {
        const prod = productosReales.find(p => p.id === item.id);
        if(prod) updates[`negocios/${currentUID}/inventario/${item.id}/stock`] = prod.stock;
      });
      await update(ref(db), updates);
    } catch(e) { console.error("Error sincronizando venta offline", e); }
  });
  
  localStorage.removeItem('pos_ventas_offline');
  if (window.Swal) {
    Swal.fire({
      icon: 'success',
      title: '¡Sincronización Completa!',
      text: 'Las ventas sin conexión se han sincronizado con el servidor.',
      toast: true,
      position: 'top-end',
      showConfirmButton: false,
      timer: 3000
    });
  }
}

window.cerrarSesion = function(e) { 
  if(e) e.preventDefault(); 
  
  if (window.Swal) {
    Swal.fire({
      title: '¿Cerrar sesión?',
      text: "Tendrás que volver a ingresar tus credenciales.",
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Sí, salir',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        signOut(auth).then(() => window.location.replace('/'));
      }
    });
  } else {
    if(confirm('¿Seguro que deseas cerrar sesión?')) {
      signOut(auth).then(() => window.location.replace('/'));
    }
  }
}

// ==============================================================
// RECORRIDO GUIADO PARA USUARIOS NUEVOS (ONBOARDING)
// ==============================================================
window.iniciarTour = function() {
  if (!window.driver) {
      console.warn("Driver.js no está cargado.");
      return;
  }
  
  const driver = window.driver.js.driver;
  
  const tourObj = driver({
    showProgress: true,
    doneBtnText: '¡Empezar a trabajar!',
    nextBtnText: 'Siguiente &rarr;',
    prevBtnText: '&larr; Anterior',
    progressText: 'Paso {{current}} de {{total}}',
    allowClose: false, 
    steps: [
      { 
        popover: { 
          title: '¡Bienvenido a Premium POS! 🚀', 
          description: 'Vamos a dar un recorrido súper rápido para que aprendas a usar tu nuevo sistema. ¡Será cuestión de segundos!' 
        } 
      },
      { 
        element: 'a[href="inventario"]', 
        popover: { 
          title: '1. Tu Inventario', 
          description: '¡Aquí empieza todo! En esta sección podrás registrar tus productos, ponerles foto, precios y controlar tu stock.', 
          side: "right", align: 'start' 
        } 
      },
      { 
        element: '.search-box', 
        popover: { 
          title: '2. Buscador Rápido', 
          description: 'Cuando ya tengas productos, búscalos aquí por nombre o escanéalos con tu lector de código de barras.', 
          side: "bottom", align: 'start' 
        } 
      },
      { 
        element: '#cart-panel', 
        popover: { 
          title: '3. Panel de Facturación', 
          description: 'Los productos que selecciones aparecerán aquí. Podrás aplicar descuentos, elegir al cliente, y cobrar en efectivo o a crédito (Sistecrédito, PayJoy, etc).', 
          side: "left", align: 'start' 
        } 
      },
      { 
        element: 'a[href="panel"]', 
        popover: { 
          title: '4. Panel Financiero', 
          description: 'Aquí verás las gráficas de tus ganancias reales y podrás actualizar el Logo y NIT de tu negocio para que salgan en los recibos.', 
          side: "right", align: 'start' 
        } 
      },
      { 
        popover: { 
          title: '¡Todo listo! 🎉', 
          description: 'Ya tienes el control total de tu negocio. El primer paso lógico es ir al Inventario y crear tu primer producto. ¡Mucho éxito!' 
        } 
      }
    ]
  });
  
  tourObj.drive();
}

// ==============================================================
// APERTURA DE CAJA DIARIA (BASE INICIAL DE HOY)
// ==============================================================
async function verificarAperturaCajaHoy() {
  const uid = currentUID || (auth.currentUser && auth.currentUser.uid);
  if (!uid || aperturaCajaVerificada || !navigator.onLine) return;

  aperturaCajaVerificada = true;
  const hoy = obtenerFechaHoyCol();

  try {
    const [aperturaSnap, cierreSnap] = await Promise.all([
      get(ref(db, `negocios/${uid}/aperturas_caja/${hoy}`)),
      get(ref(db, `negocios/${uid}/cierres_caja/${hoy}`))
    ]);

    // Si ya se registró base hoy o la caja de hoy ya está cerrada, no vuelve a preguntar
    if (aperturaSnap.exists() || cierreSnap.exists()) return;

    if (!window.Swal) return;

    const result = await Swal.fire({
      title: 'Base inicial hoy',
      html: `
        <p style="font-size: 13px; color: #64748b; margin-bottom: 14px;">
          Antes de iniciar operaciones hoy (<b>${hoy}</b>), ingresa el efectivo con el que abres caja:
        </p>
        <input id="swal-base-inicial-hoy" class="swal2-input" placeholder="Ej: 100.000" inputmode="numeric" style="margin: 0 auto; width: 100%; font-size: 20px; font-weight: bold; text-align: center;">
      `,
      icon: 'info',
      showDenyButton: true,
      confirmButtonText: '<i class="fas fa-check"></i> Confirmar base',
      denyButtonText: 'Iniciar en $0',
      confirmButtonColor: '#10b981',
      denyButtonColor: '#64748b',
      allowOutsideClick: false,
      allowEscapeKey: false,
      didOpen: () => {
        const input = document.getElementById('swal-base-inicial-hoy');
        if (input) {
          input.focus();
          input.addEventListener('input', function() {
            const val = this.value.replace(/\D/g, '');
            this.value = val ? new Intl.NumberFormat('es-CO').format(val) : '';
          });
        }
      },
      preConfirm: () => {
        const raw = document.getElementById('swal-base-inicial-hoy')?.value.replace(/\D/g, '') || '';
        if (raw === '') {
          Swal.showValidationMessage('Escribe un valor o elige "Iniciar en $0".');
          return false;
        }
        return Number(raw);
      }
    });

    const montoBase = result.isConfirmed ? Number(result.value || 0) : 0;
    const responsable = document.getElementById('global-nombre-usuario')?.textContent || 'Cajero';

    await set(ref(db, `negocios/${uid}/aperturas_caja/${hoy}`), {
      fecha: hoy,
      base_inicial: montoBase,
      hora_apertura: new Date().toISOString(),
      responsable: responsable
    });

    Swal.fire({
      icon: 'success',
      title: 'Caja abierta',
      text: `Base inicial de hoy: ${formatearMoneda(montoBase)}`,
      toast: true,
      position: 'top-end',
      showConfirmButton: false,
      timer: 2500
    });
  } catch (err) {
    console.error('Error verificando apertura de caja:', err);
    aperturaCajaVerificada = false;
  }
}