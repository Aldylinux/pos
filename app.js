// 1. Base de datos simulada de productos
const productosDB = [
  { id: 1, nombre: "Cargador Tipo C 20W Original", precio: 25000, icono: "fa-plug" },
  { id: 2, nombre: "Audífonos Bluetooth In-Ear", precio: 45000, icono: "fa-headphones" },
  { id: 3, nombre: "Display Redmi Note 14 Pro", precio: 150000, icono: "fa-mobile-alt" },
  { id: 4, nombre: "Mantenimiento Preventivo", precio: 80000, icono: "fa-wrench" },
  { id: 5, nombre: "Cable USB a Lightning", precio: 15000, icono: "fa-bolt" },
  { id: 6, nombre: "Vidrio Templado Cerámico", precio: 10000, icono: "fa-shield-alt" }
];

// Datos del comercio de prueba (Esto luego vendrá de Firebase por cada cliente)
const comercioDemo = {
  nombre: "Premium POS Demo",
  propietario: "Tu Cliente SaaS",
  nit: "123456789-0",
  direccion: "Centro, Fresno - Tolima",
  telefono: "300 000 0000",
  leyenda: "No Responsable de IVA – Art. 437 Parágrafo 3 Estatuto Tributario"
};

let carrito = [];

// 2. Renderizar productos en el HTML
function renderizarProductos() {
  const grid = document.getElementById('grid-productos');
  grid.innerHTML = '';

  productosDB.forEach(prod => {
    const card = document.createElement('div');
    card.className = 'product-card';
    card.onclick = () => agregarAlCarrito(prod.id);
    
    card.innerHTML = `
      <div class="product-image"><i class="fas ${prod.icono}"></i></div>
      <div class="product-title">${prod.nombre}</div>
      <div class="product-price">${formatearMoneda(prod.precio)}</div>
    `;
    grid.appendChild(card);
  });
}

// 3. Funciones del Carrito
function agregarAlCarrito(id) {
  const producto = productosDB.find(p => p.id === id);
  const itemEnCarrito = carrito.find(item => item.id === id);

  if (itemEnCarrito) {
    itemEnCarrito.cantidad++;
  } else {
    carrito.push({ ...producto, cantidad: 1 });
  }
  actualizarCarritoHTML();
}

function modificarCantidad(id, cambio) {
  const index = carrito.findIndex(item => item.id === id);
  if (index !== -1) {
    carrito[index].cantidad += cambio;
    if (carrito[index].cantidad <= 0) carrito.splice(index, 1);
    actualizarCarritoHTML();
  }
}

function vaciarCarrito() {
  carrito = [];
  actualizarCarritoHTML();
}

function formatearMoneda(valor) {
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(valor);
}

// 4. Actualizar el panel derecho
function actualizarCarritoHTML() {
  const lista = document.getElementById('lista-carrito');
  const spanGranTotal = document.getElementById('gran-total');
  const spanTotalArticulos = document.getElementById('total-articulos');

  if (carrito.length === 0) {
    lista.innerHTML = `
      <div class="empty-cart">
        <i class="fas fa-shopping-basket"></i>
        <p>El carrito está vacío</p>
      </div>`;
    spanGranTotal.textContent = "$0";
    spanTotalArticulos.textContent = "0";
    return;
  }

  lista.innerHTML = '';
  let total = 0;
  let articulos = 0;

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
        <button class="qty-btn" onclick="modificarCantidad(${item.id}, -1)">-</button>
        <span>${item.cantidad}</span>
        <button class="qty-btn" onclick="modificarCantidad(${item.id}, 1)">+</button>
      </div>
    `;
    lista.appendChild(div);
  });

  spanGranTotal.textContent = formatearMoneda(total);
  spanTotalArticulos.textContent = articulos;
}

// 5. Motor de impresión legal (El blindaje DIAN)
function procesarCobro() {
  if (carrito.length === 0) return alert("Agrega productos al carrito primero.");

  const numComprobante = Math.floor(Math.random() * 10000) + 1; // Simulación de consecutivo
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
        <h2 style="margin:0; font-size: 16px;">${comercioDemo.nombre}</h2>
        <p style="margin: 4px 0; font-size: 11px;">
          Prop: ${comercioDemo.propietario}<br>
          NIT/CC: ${comercioDemo.nit}<br>
          ${comercioDemo.direccion}<br>
          Tel: ${comercioDemo.telefono}
        </p>
        
        <p style="margin: 10px 0; border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 5px 0;">
          <strong>COMPROBANTE INTERNO DE VENTA</strong><br>
          No. NV-${numComprobante}<br>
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
        ${comercioDemo.leyenda}<br><br>
        * Este documento sirve como base para el Documento Soporte en adquisiciones efectuadas a sujetos no obligados a expedir factura *
      </p>
    </div>
  `;

  // Abrir ventana oculta y disparar impresión
  const ventanaImpresion = window.open('', '_blank', 'width=300,height=500');
  ventanaImpresion.document.write(contenidoTiquete);
  ventanaImpresion.document.close();
  
  // Imprimir y vaciar carrito tras imprimir
  setTimeout(() => {
    ventanaImpresion.print();
    ventanaImpresion.close();
    vaciarCarrito();
  }, 500);
}

// Inicializar la app
window.onload = renderizarProductos;