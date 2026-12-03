import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getDatabase, ref, onValue } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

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

const connectedRef = ref(db, ".info/connected");
onValue(connectedRef, (snap) => {
  if (typeof window.setNetworkBadge === 'function') {
    window.setNetworkBadge(snap.val() === true);
  }
});

let currentUID = null;
let initialLoad = true;
let historialVentas = []; 
let comercioActivoParaPDF = {}; 
let ventaActivaParaCompartir = null; 

const inputFecha = document.getElementById('filtro-fecha');
if (inputFecha) inputFecha.value = new Date().toISOString().split('T')[0];

setPersistence(auth, browserLocalPersistence).then(() => {
  onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUID = user.uid;
      initialLoad = false;
      const correoUsuarioSpan = document.getElementById('global-correo-usuario');
      if(correoUsuarioSpan) correoUsuarioSpan.textContent = user.email;
      cargarHistorial();
    } else {
      if (!initialLoad) window.location.replace('/');
      else setTimeout(() => { if(!auth.currentUser) window.location.replace('/'); }, 1000);
    }
  });
}).catch(console.error);

function cargarHistorial() {
  const perfilRef = ref(db, `negocios/${currentUID}/perfil`);
  onValue(perfilRef, (snapshot) => {
    if (snapshot.exists()) {
      const datos = snapshot.val();
      comercioActivoParaPDF = datos; 
      
      const nombreGlobalSpan = document.getElementById('global-nombre-negocio');
      if (nombreGlobalSpan) nombreGlobalSpan.textContent = datos.nombre_comercial;
      
      const nombreUsuarioSpan = document.getElementById('global-nombre-usuario');
      if (nombreUsuarioSpan) {
        if(datos.nombre_comercial.includes("TecnoAldy")) nombreUsuarioSpan.textContent = "Aldibier Rivera";
        else if(datos.nombre_comercial.includes("Cell Shopping")) nombreUsuarioSpan.textContent = "Giovanny Ortegon";
        else nombreUsuarioSpan.textContent = datos.propietario;
      }
    }
  });

  const historialRef = ref(db, `negocios/${currentUID}/historial`);
  onValue(historialRef, (snapshot) => {
    historialVentas = [];
    if (snapshot.exists()) {
      const data = snapshot.val();
      for (const key in data) {
        historialVentas.push({ id: key, ...data[key] });
      }
      historialVentas.sort((a, b) => new Date(b.fecha_hora) - new Date(a.fecha_hora));
    }
    renderizarTablaYCuadre();
  });
}

function renderizarTablaYCuadre() {
  const fechaSeleccionada = document.getElementById('filtro-fecha') ? document.getElementById('filtro-fecha').value : new Date().toISOString().split('T')[0];
  const tabla = document.getElementById('tabla-historial');
  if(!tabla) return;
  
  tabla.innerHTML = '';
  let totalCaja = 0;
  let contadorComprobantes = 0;

  const ventasFiltradas = historialVentas.filter(venta => venta.fecha_filtro === fechaSeleccionada);

  if (ventasFiltradas.length === 0) {
    tabla.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted); padding: 30px;">No hay ventas registradas en esta fecha.</td></tr>`;
  } else {
    ventasFiltradas.forEach(venta => {
      totalCaja += venta.total;
      contadorComprobantes++;

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${venta.comprobante}</strong></td>
        <td>${venta.fecha_hora}</td>
        <td>${venta.cliente}</td>
        <td><span style="background: var(--input-bg); padding: 4px 8px; border-radius: 4px; font-size: 12px; border: 1px solid var(--border-color);">${venta.metodo_pago}</span></td>
        <td style="font-weight: bold; color: #2e7d32;">${formatearMoneda(venta.total)}</td>
        <td>
          <div style="display: flex; gap: 8px;">
            <button class="btn-reimprimir" onclick="reimprimirVenta('${venta.id}')" title="Reimprimir (80mm)"><i class="fas fa-print"></i></button>
            <button class="btn-reimprimir" style="color: #ea580c; border-color: #ffedd5; background: #fff7ed;" onclick="abrirModalCompartir('${venta.id}')" title="Opciones de Factura"><i class="fas fa-share-square"></i> Factura</button>
          </div>
        </td>
      `;
      tabla.appendChild(tr);
    });
  }

  const totalElem = document.getElementById('total-caja-hoy');
  if (totalElem) totalElem.textContent = formatearMoneda(totalCaja);
  
  const compElem = document.getElementById('total-comprobantes-hoy');
  if (compElem) compElem.textContent = contadorComprobantes;
}

if (inputFecha) inputFecha.addEventListener('change', renderizarTablaYCuadre);

// ================= 1. REIMPRESIÓN TÉRMICA (80mm B/N) =================
window.reimprimirVenta = function(idVenta) {
  const venta = historialVentas.find(v => v.id === idVenta);
  if (venta && venta.html_tiquete) {
    const ventanaImpresion = window.open('', '_blank', 'width=300,height=500');
    ventanaImpresion.document.write(venta.html_tiquete);
    ventanaImpresion.document.close();
    setTimeout(() => {
      ventanaImpresion.print();
      ventanaImpresion.close();
    }, 500);
  } else {
    alert("El formato de este recibo no se pudo recuperar.");
  }
}

// ================= COMPARTIR FACTURA =================
window.abrirModalCompartir = function(idVenta) {
  ventaActivaParaCompartir = historialVentas.find(v => v.id === idVenta);
  if(ventaActivaParaCompartir) {
    document.getElementById('share-comp').textContent = ventaActivaParaCompartir.comprobante;
    document.getElementById('modal-compartir').style.display = 'flex';
  }
}

window.cerrarModalCompartir = function() {
  document.getElementById('modal-compartir').style.display = 'none';
  ventaActivaParaCompartir = null;
}

// ================= FUNCIÓN MAESTRA: CREAR EL HTML DE LA FACTURA DIGITAL =================
function construirHTMLFacturaPDF(venta) {
  const negocio = comercioActivoParaPDF;
  
  let clienteNombre = venta.cliente;
  let clienteDoc = "N/A";
  if (venta.cliente.includes('(')) {
    const partes = venta.cliente.split(' (');
    clienteNombre = partes[0];
    clienteDoc = partes[1].replace(')', '');
  }

  let filasProductos = '';
  if (venta.items) {
    venta.items.forEach(item => {
      const obsHTML = item.observacion ? `<br><span style="font-size: 11px; color: #666;">📝 ${item.observacion}</span>` : '';
      filasProductos += `
        <tr style="border-bottom: 1px solid #eee;">
          <td style="padding: 12px 10px; text-align: center; color: #333;">${item.cantidad}</td>
          <td style="padding: 12px 10px; text-align: left; color: #333; font-weight: 500;">${item.nombre} ${obsHTML}</td>
          <td style="padding: 12px 10px; text-align: right; color: #333;">${formatearMoneda(item.precio_unitario)}</td>
          <td style="padding: 12px 10px; text-align: right; color: #333; font-weight: bold;">${formatearMoneda(item.subtotal)}</td>
        </tr>
      `;
    });
  }

  let seccionCredito = '';
  if (venta.metodo_pago === 'Plataforma (Crédito)') {
    seccionCredito = `
      <p style="margin: 5px 0; font-size: 14px; color: #333;"><strong>Cuota Inicial (Abono):</strong> ${formatearMoneda(venta.cuota_inicial)}</p>
      <p style="margin: 5px 0; font-size: 14px; color: #ea580c; font-weight: bold;">Saldo a Financiar: ${formatearMoneda(venta.total_venta - venta.cuota_inicial)}</p>
    `;
  }

  // --- NUEVO: Cuadro de observaciones generales en la parte izquierda ---
  let cuadroObservaciones = '';
  if (venta.observaciones && venta.observaciones.trim() !== '') {
    cuadroObservaciones = `
      <div style="background: #fff7ed; border: 1px dashed #fdba74; padding: 15px; border-radius: 8px; min-width: 250px; max-width: 350px;">
        <p style="margin: 0 0 5px 0; font-size: 12px; color: #ea580c; font-weight: bold;">OBSERVACIONES / GARANTÍA:</p>
        <p style="margin: 0; font-size: 13px; color: #431407; font-style: italic;">${venta.observaciones}</p>
      </div>
    `;
  }

  const htmlFactura = `
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <title>Factura ${venta.comprobante}</title>
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background: #f9fafb; padding: 20px; }
        .factura-container { max-width: 800px; margin: 0 auto; background: #ffffff; padding: 40px; box-shadow: 0 10px 30px rgba(0,0,0,0.1); border-radius: 8px; }
        @media print {
          body { background: #ffffff; padding: 0; }
          .factura-container { box-shadow: none; padding: 0; max-width: 100%; }
        }
        /* Importamos fuente cursiva para las firmas */
        @import url('https://fonts.googleapis.com/css2?family=Dancing+Script:wght@700&display=swap');
        .firma-texto { font-family: 'Dancing Script', cursive; font-size: 28px; color: #1e293b; padding-bottom: 5px; }
      </style>
    </head>
    <body>
      <div class="factura-container">
        
        <!-- Encabezado -->
        <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #ea580c; padding-bottom: 20px; margin-bottom: 30px;">
          <div style="display: flex; align-items: center; gap: 20px;">
            <img src="logo.png" alt="Logo" style="width: 100px; height: 100px; object-fit: contain;">
            <div>
              <h1 style="color: #6b21a8; margin: 0; font-size: 32px; text-transform: uppercase; letter-spacing: 1px;">${negocio.nombre_comercial}</h1>
              <p style="margin: 8px 0 0 0; font-size: 14px; color: #555; line-height: 1.5;">
                NIT: ${negocio.documento}<br>
                ${negocio.direccion}<br>
                Tel: ${negocio.telefono}
              </p>
            </div>
          </div>
          <div style="text-align: right;">
            <h2 style="margin: 0; font-size: 22px; color: #333; font-weight: normal;">FACTURA DE VENTA</h2>
            <p style="margin: 5px 0 0 0; font-size: 20px; font-weight: bold; color: #ea580c;">No. ${venta.comprobante}</p>
            <p style="margin: 5px 0 0 0; font-size: 14px; color: #666; text-transform: uppercase;">${venta.fecha_hora}</p>
          </div>
        </div>
        
        <!-- Datos del Cliente -->
        <div style="margin-bottom: 30px;">
          <h3 style="margin: 0 0 10px 0; font-size: 15px; color: #333; border-bottom: 1px solid #e5e7eb; padding-bottom: 5px;">DATOS DEL CLIENTE:</h3>
          <table style="width: 100%; font-size: 14px; color: #444;">
            <tr>
              <td style="padding: 4px 0; width: 100px;"><strong>Nombre:</strong></td>
              <td style="padding: 4px 0; text-transform: uppercase;">${clienteNombre}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0;"><strong>Doc / NIT:</strong></td>
              <td style="padding: 4px 0;">${clienteDoc}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0;"><strong>Forma Pago:</strong></td>
              <td style="padding: 4px 0; font-weight: bold; color: #0284c7;">${venta.metodo_pago}</td>
            </tr>
          </table>
        </div>

        <!-- Tabla de Productos -->
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 30px;">
          <thead>
            <tr style="background-color: #ea580c; color: white;">
              <th style="padding: 12px 10px; text-align: center; border: 1px solid #c2410c; font-size: 14px;">Cant.</th>
              <th style="padding: 12px 10px; text-align: left; border: 1px solid #c2410c; font-size: 14px;">Descripción del Producto</th>
              <th style="padding: 12px 10px; text-align: right; border: 1px solid #c2410c; font-size: 14px;">V. Unitario</th>
              <th style="padding: 12px 10px; text-align: right; border: 1px solid #c2410c; font-size: 14px;">Valor Total</th>
            </tr>
          </thead>
          <tbody>
            ${filasProductos}
          </tbody>
        </table>

        <!-- Totales y Observaciones Alineados -->
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 40px;">
          
          <!-- Cuadro Izquierdo (Observaciones) -->
          <div>
             ${cuadroObservaciones}
          </div>

          <!-- Cuadro Derecho (Totales) -->
          <div style="text-align: right; background: #f8fafc; padding: 20px; border-radius: 8px; border: 1px solid #e2e8f0; min-width: 250px;">
            <p style="margin: 0 0 10px 0; font-size: 18px; color: #333;"><strong>Valor Total: </strong> <span style="font-size: 22px;">${formatearMoneda(venta.total_venta)}</span></p>
            ${seccionCredito}
          </div>
        </div>

        <!-- Pie de página (Legal y Firmas Digitales) -->
        <div style="margin-top: 50px; font-size: 11px; color: #666; text-align: center; border-top: 1px solid #e5e7eb; padding-top: 20px;">
          <p style="margin-bottom: 30px;">${negocio.leyenda || '* Documento Soporte en adquisiciones a sujetos no obligados a expedir factura *'}</p>
          
          <div style="display: flex; justify-content: space-around; margin-top: 50px;">
            <div style="width: 200px; text-align: center;">
              <div class="firma-texto">${venta.vendedor.toLowerCase()}</div>
              <div style="border-top: 1px solid #333; padding-top: 5px;">
                <strong>Firma Vendedor</strong><br>${venta.vendedor}
              </div>
            </div>
            
            <div style="width: 200px; text-align: center;">
              <div class="firma-texto">${clienteNombre.toLowerCase()}</div>
              <div style="border-top: 1px solid #333; padding-top: 5px;">
                <strong>Firma Cliente</strong><br>${clienteNombre}
              </div>
            </div>
          </div>
        </div>

      </div>
    </body>
    </html>
  `;
  return htmlFactura;
}


// ================= 2. VER FACTURA DIGITAL (PDF) =================
window.generarFacturaDigital = function() {
  if(!ventaActivaParaCompartir) return;
  const htmlFactura = construirHTMLFacturaPDF(ventaActivaParaCompartir);
  cerrarModalCompartir();
  
  // Abre una ventana nueva lista para Imprimir/Guardar como PDF
  const ventanaPDF = window.open('', '_blank');
  ventanaPDF.document.write(htmlFactura);
  ventanaPDF.document.close();
  
  // Imprimir automáticamente
  setTimeout(() => {
    ventanaPDF.print();
  }, 800);
}

// ================= 3. ENVIAR FACTURA (PDF DIRECTO POR WHATSAPP/CORREO) =================
window.enviarWhatsApp = async function() {
  if(!ventaActivaParaCompartir) return;
  
  const venta = ventaActivaParaCompartir;
  const htmlFactura = construirHTMLFacturaPDF(venta);
  cerrarModalCompartir();

  // Si estamos en un celular que soporte compartir archivos
  if (navigator.share) {
    try {
      // 1. Crear un pequeño iframe oculto para "dibujar" la factura
      const iframe = document.createElement('iframe');
      iframe.style.display = 'none';
      document.body.appendChild(iframe);
      
      iframe.contentWindow.document.open();
      iframe.contentWindow.document.write(htmlFactura);
      iframe.contentWindow.document.close();

      // 2. Aquí alertamos al usuario que imprima en PDF para compartir
      alert("Tu celular no permite crear PDFs directamente desde la web, pero es súper fácil enviarlo:\n\n1. En la siguiente pantalla, elige 'Guardar como PDF' o 'Imprimir'.\n2. Guárdalo y compártelo por WhatsApp al cliente.");
      
      setTimeout(() => {
        iframe.contentWindow.print();
        setTimeout(() => document.body.removeChild(iframe), 1000);
      }, 500);
      
    } catch (error) {
      console.log('Error al intentar compartir:', error);
      enviarResumenTexto(venta);
    }
  } else {
    // Si está en PC, enviamos el resumen bonito por chat web
    enviarResumenTexto(venta);
  }
}

function enviarResumenTexto(venta) {
  const nombreNegocio = document.getElementById('global-nombre-negocio').textContent || 'TecnoAldy';
  let clienteNombre = venta.cliente;
  if (venta.cliente.includes('(')) clienteNombre = venta.cliente.split(' (')[0];
  
  let texto = `*🧾 FACTURA DE VENTA*\n`;
  texto += `*${nombreNegocio.toUpperCase()}*\n\n`;
  texto += `*Comprobante:* ${venta.comprobante}\n`;
  texto += `*Fecha:* ${venta.fecha_hora}\n`;
  texto += `*Cliente:* ${clienteNombre}\n`;
  texto += `--------------------------------\n`;
  texto += `*CANT | DESCRIPCIÓN | TOTAL*\n`;
  texto += `--------------------------------\n`;
  
  if (venta.items) {
    venta.items.forEach(item => {
      texto += `${item.cantidad}x ${item.nombre}\n`;
      texto += `   ${formatearMoneda(item.subtotal)}\n`;
      if(item.observacion) texto += `   📝 ${item.observacion}\n`;
    });
  }
  
  texto += `--------------------------------\n`;
  texto += `*TOTAL A PAGAR: ${formatearMoneda(venta.total_venta)}*\n`;
  texto += `Método de pago: ${venta.metodo_pago}\n`;
  
  if (venta.metodo_pago === 'Plataforma (Crédito)') {
    texto += `Cuota Inicial: ${formatearMoneda(venta.cuota_inicial)}\n`;
    texto += `Saldo Financiado: ${formatearMoneda(venta.total_venta - venta.cuota_inicial)}\n`;
  }
  if (venta.observaciones && venta.observaciones.trim() !== '') {
    texto += `\n*Observaciones:* ${venta.observaciones}\n`;
  }
  
  texto += `\n✨ _¡Gracias por preferirnos!_ 📱💻\n_(Puedes solicitarnos el comprobante en formato PDF detallado)_`;
  
  window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(texto)}`, '_blank');
}

function formatearMoneda(valor) {
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(valor);
}

window.cerrarSesion = function(e) {
  if(e) e.preventDefault();
  signOut(auth).then(() => {
    window.location.replace('/');
  });
}