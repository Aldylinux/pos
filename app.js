import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getDatabase, ref, get, onValue } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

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
let carrito = [];
let currentUID = null;
let initialLoad = true;

// 1. Verificar Sesión con persistencia fuerte
setPersistence(auth, browserLocalPersistence).then(() => {
  onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUID = user.uid;
      initialLoad = false;
      cargarPerfilYProductos();
    } else {
      if (!initialLoad) {
          window.location.replace('index.html');
      } else {
        setTimeout(() => {
            if(!auth.currentUser) window.location.replace('index.html');
        }, 1000);
      }
    }
  });
}).catch((error) => console.error("Error persistencia:", error));

function cargarPerfilYProductos() {
  const negocioRef = ref(db, `negocios/${currentUID}`);
  get(negocioRef).then((snapshot) => {
    if (snapshot.exists()) {
      const data = snapshot.val();
      comercioActivo = {
        nombre: data.perfil.nombre_comercial,
        propietario: data.perfil.propietario,
        nit: data.perfil.documento,
        direccion: data.perfil.direccion,
        telefono: data.perfil.telefono,
        leyenda: data.configuracion_legal.leyenda,
        prefijo: data.configuracion_legal.prefijo_documento
      };
      if (document.getElementById('nombre-negocio-ui')) {
        document.getElementById('nombre-negocio-ui').textContent = comercioActivo.nombre;
      }
    }
  });

  const inventarioRef = ref(db, `negocios/${currentUID}/inventario`);
  onValue(inventarioRef, (snapshot) => {
    productosReales = []; 
    if (snapshot.exists()) {
      const productos = snapshot.val();
      for (const key in productos) {
        productosReales.push({ id: key, ...productos[key] });
      }
    }
    renderizarProductos();
  });
}

function renderizarProductos() {
  const grid = document.getElementById('grid-productos');
  grid.innerHTML = '';

  if (productosReales.length === 0) {
    grid.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; color: #718096; padding: 40px;">No hay productos en tu inventario. Agrégalos desde la pestaña "Inventario".</div>`;
    return;
  }

  productosReales.forEach(prod => {
    const card = document.createElement('div');
    card.className = 'product-card';
    card.onclick = () => agregarAlCarrito(prod.id);
    
    const imgElement = prod.imagen 
      ? `<img src="${prod.imagen}" style="width:100%; height:110px; object-fit:cover; border-radius:8px; margin-bottom:15px;">` 
      : `<div class="product-image" style="width:100%; height:110px; background:#f8fafc; border-radius:8px; margin-bottom:15px; display:flex; align-items:center; justify-content:center; color:#718096; font-size:40px;"><i class="fas fa-box"></i></div>`;
    
    card.innerHTML = `
      ${imgElement}
      <div class="product-title" style="font-size:14px; font-weight:600; margin-bottom:8px; color:#2d3748; height:38px; overflow:hidden;">${prod.nombre}</div>
      <div class="product-price" style="font-size:16px; font-weight:bold; color:#d32f2f;">${formatearMoneda(prod.precio)}</div>
    `;
    grid.appendChild(card);
  });
}

window.agregarAlCarrito = function(id) {
  const producto = productosReales.find(p => p.id === id);
  if (!producto) return;

  const itemEnCarrito = carrito.find(item => item.id === id);
  if (itemEnCarrito) {
    itemEnCarrito.cantidad++;
  } else {
    carrito.push({ ...producto, cantidad: 1 });
  }
  actualizarCarritoHTML();
}

window.modificarCantidad = function(id, cambio) {
  const index = carrito.findIndex(item => item.id === id);
  if (index !== -1) {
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
  const spanGranTotal = document.getElementById('gran-total');
  const spanTotalArticulos = document.getElementById('total-articulos');

  if (carrito.length === 0) {
    lista.innerHTML = `<div class="empty-cart"><i class="fas fa-shopping-basket"></i><p>El carrito está vacío</p></div>`;
    spanGranTotal.textContent = "$0";
    spanTotalArticulos.textContent = "0";
    return;
  }

  lista.innerHTML = '';
  let total = 0, articulos = 0;
  
  carrito.forEach(item => {
    const subtotal = item.precio * item.cantidad;
    total += subtotal;
    articulos += item.cantidad;
    
    const div = document.createElement('div');
    div.className = 'cart-item';
    div.innerHTML = `
      <div class="item-info">
        <div class="item-title">${item.nombre}</div>
        <div class="item-price">${formatearMoneda(subtotal)}</div>
      </div>
      <div class="item-controls">
        <button class="qty-btn" onclick="modificarCantidad('${item.id}', -1)">-</button>
        <span>${item.cantidad}</span>
        <button class="qty-btn" onclick="modificarCantidad('${item.id}', 1)">+</button>
      </div>
    `;
    lista.appendChild(div);
  });
  
  spanGranTotal.textContent = formatearMoneda(total);
  spanTotalArticulos.textContent = articulos;
}

window.procesarCobro = function() {
  if (carrito.length === 0) return alert("Agrega productos al carrito primero.");

  const numComprobante = Math.floor(Math.random() * 10000) + 1; 
  let totalVenta = 0;
  let htmlItems = '';
  
  carrito.forEach(item => {
    const subtotal = item.precio * item.cantidad;
    totalVenta += subtotal;
    htmlItems += `
      <tr>
        <td style="padding: 3px 0;">${item.cantidad}x ${item.nombre}</td>
        <td style="text-align: right; padding: 3px 0;">${formatearMoneda(subtotal)}</td>
      </tr>
    `;
  });

  const fechaActual = new Date().toLocaleString('es-CO');

  const contenidoTiquete = `
    <div style="font-family: monospace; width: 58mm; padding: 2mm; color: #000;">
      <div style="text-align: center;">
        <h2 style="margin:0; font-size: 16px;">${comercioActivo.nombre}</h2>
        <p style="margin: 4px 0; font-size: 11px;">
          Prop: ${comercioActivo.propietario}<br>
          NIT/CC: ${comercioActivo.nit}<br>
          ${comercioActivo.direccion}<br>
          Tel: ${comercioActivo.telefono}
        </p>
        
        <p style="margin: 10px 0; border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 5px 0;">
          <strong>COMPROBANTE INTERNO DE VENTA</strong><br>
          No. ${comercioActivo.prefijo}-${numComprobante}<br>
          Fecha: ${fechaActual}
        </p>
      </div>
      
      <table style="width: 100%; font-size: 11px; text-align: left; border-collapse: collapse;">
        ${htmlItems}
      </table>
      
      <p style="margin: 10px 0; border-top: 1px dashed #000; padding-top: 5px; font-size: 14px; text-align: right;">
        <strong>TOTAL: ${formatearMoneda(totalVenta)}</strong>
      </p>
      
      <p style="font-size: 9px; margin-top: 15px; text-align: center; line-height: 1.2;">
        ${comercioActivo.leyenda}<br><br>
        * Este documento sirve como base para el Documento Soporte en adquisiciones efectuadas a sujetos no obligados a expedir factura *
      </p>
    </div>
  `;

  const ventanaImpresion = window.open('', '_blank', 'width=300,height=500');
  ventanaImpresion.document.write(contenidoTiquete);
  ventanaImpresion.document.close();
  
  setTimeout(() => {
    ventanaImpresion.print();
    ventanaImpresion.close();
    vaciarCarrito();
  }, 500);
}

window.cerrarSesion = function(e) {
  if(e) e.preventDefault();
  signOut(auth).then(() => {
    window.location.href = 'index.html';
  });
}