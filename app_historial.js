import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getDatabase, ref, onValue, remove, get } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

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

// ====== SISTEMA DE ROLES ======
if (!localStorage.getItem('pos_rol')) localStorage.setItem('pos_rol', 'cajero');
const currentRol = localStorage.getItem('pos_rol');

function actualizarUIPorRol() {
  if (currentRol === 'admin') {
    const cajaCajero = document.getElementById('rol-cajero-box');
    const cajaAdmin = document.getElementById('rol-admin-box');
    if(cajaCajero) cajaCajero.style.display = 'none';
    if(cajaAdmin) cajaAdmin.style.display = 'block';
  }
  // No ocultamos el resumen de caja porque nos confirmaste que el cajero sí debe verlo
}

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
      
      actualizarUIPorRol();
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
      historialVentas.sort((a, b) => (a.id < b.id) ? 1 : -1);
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

      // BOTÓN ELIMINAR SOLO VISIBLE PARA EL DUEÑO (ADMIN)
      let btnEliminarHTML = '';
      if (currentRol === 'admin') {
          btnEliminarHTML = `<button class="btn-reimprimir" style="color: #e53935; border-color: #fee2e2; background: #fef2f2;" onclick="eliminarFactura('${venta.id}', '${venta.comprobante}')" title="Eliminar Factura Permanentemente"><i class="fas fa-trash-alt"></i></button>`;
      }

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
            ${btnEliminarHTML}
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

// ================= ELIMINAR FACTURA (SOLO ADMIN) =================
window.eliminarFactura = function(idVenta, comprobante) {
  if (window.Swal) {
    Swal.fire({
      title: `¿Eliminar factura ${comprobante}?`,
      text: "Se borrará del historial permanentemente. (No devuelve el stock de los productos automáticamente)",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e53935',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        remove(ref(db, `negocios/${currentUID}/historial/${idVenta}`)).then(() => {
           Swal.fire({icon: 'success', title: 'Eliminada', text: 'La factura fue eliminada.', timer: 1500, showConfirmButton: false});
        });
      }
    });
  } else {
    if(confirm(`¿Seguro que deseas eliminar la factura ${comprobante} permanentemente?`)) {
        remove(ref(db, `negocios/${currentUID}/historial/${idVenta}`));
    }
  }
}

// ================= REIMPRESIÓN TÉRMICA (80mm B/N) =================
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
    if(window.Swal) Swal.fire({ icon: 'error', title: 'Oops...', text: 'El formato de este recibo no se pudo recuperar.', confirmButtonColor: '#ea580c' });
    else alert('El formato de este recibo no se pudo recuperar.');
  }
}

// ================= COMPARTIR FACTURA =================
window.abrirModalCompartir = function(idVenta) {
  ventaActivaParaCompartir = historialVentas.find(v => v.id === idVenta);
  if(ventaActivaParaCompartir) {
    document.getElementById('share-comp').textContent = ventaActivaParaCompartir.comprobante;
    document.getElementById('btn-wa-action').innerHTML = `<i class="fab fa-whatsapp" style="font-size: 22px;"></i> Enviar PDF por WhatsApp`;
    document.getElementById('modal-compartir').style.display = 'flex';
  }
}

window.cerrarModalCompartir = function() {
  document.getElementById('modal-compartir').style.display = 'none';
  ventaActivaParaCompartir = null;
}

// ================= NÚCLEO HTML DE LA FACTURA DIGITAL PDF =================
function construirHTMLFacturaPDF(venta) {
  const negocio = comercioActivoParaPDF;
  
  let clienteNombre = venta.cliente;
  let clienteDoc = "N/A";
  if (venta.cliente.includes('(')) {
    const partes = venta.cliente.split(' (');
    clienteNombre = partes[0];
    clienteDoc = partes[1].replace(')', '');
  }

  const firmaVendedor = venta.vendedor.toLowerCase();
  const firmaCliente = clienteNombre.toLowerCase();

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

  let cuadroObservaciones = '';
  if (venta.observaciones && venta.observaciones.trim() !== '') {
    cuadroObservaciones = `
      <div style="background: #fff7ed; border: 1px dashed #fdba74; padding: 15px; border-radius: 8px; width: 350px; box-sizing: border-box;">
        <p style="margin: 0 0 5px 0; font-size: 12px; color: #ea580c; font-weight: bold;">OBSERVACIONES / GARANTÍA:</p>
        <p style="margin: 0; font-size: 13px; color: #431407; font-style: italic;">${venta.observaciones}</p>
      </div>
    `;
  } else {
    cuadroObservaciones = `<div style="width: 350px;"></div>`;
  }

  return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; background: #ffffff; padding: 40px; color: #333; width: 800px; box-sizing: border-box;">
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Great+Vibes&display=swap');
        .firma-texto-pdf { font-family: 'Great Vibes', cursive; font-size: 26px; color: #1e293b; padding-bottom: 5px; transform: rotate(-3deg); min-height: 35px; display: flex; align-items: flex-end; justify-content: center; text-transform: capitalize; }
      </style>
      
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

      <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 40px;">
        ${cuadroObservaciones}
        <div style="text-align: right; background: #f8fafc; padding: 20px; border-radius: 8px; border: 1px solid #e2e8f0; min-width: 250px;">
          <p style="margin: 0 0 10px 0; font-size: 18px; color: #333;"><strong>Valor Total: </strong> <span style="font-size: 22px;">${formatearMoneda(venta.total_venta)}</span></p>
          ${seccionCredito}
        </div>
      </div>

      <div style="margin-top: 50px; font-size: 11px; color: #666; text-align: center; border-top: 1px solid #e5e7eb; padding-top: 20px;">
        <p style="margin-bottom: 30px;">${negocio.leyenda || '* Documento Soporte en adquisiciones a sujetos no obligados a expedir factura *'}</p>
        
        <div style="display: flex; justify-content: space-around; margin-top: 50px;">
          <div style="width: 200px; text-align: center;">
            <div class="firma-texto-pdf">${firmaVendedor}</div>
            <div style="border-top: 1px solid #333; padding-top: 5px;">
              <strong>Firma Vendedor</strong><br>${venta.vendedor.toUpperCase()}
            </div>
          </div>
          <div style="width: 200px; text-align: center;">
            <div class="firma-texto-pdf">${firmaCliente}</div>
            <div style="border-top: 1px solid #333; padding-top: 5px;">
              <strong>Firma Cliente</strong><br>${clienteNombre.toUpperCase()}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

async function generarBlobPDF(venta) {
  const htmlString = construirHTMLFacturaPDF(venta);
  const nombreArchivo = `Factura_${venta.comprobante}.pdf`;
  
  const opt = {
    margin:       0,
    filename:     nombreArchivo,
    image:        { type: 'jpeg', quality: 0.98 },
    html2canvas:  { scale: 2, useCORS: true },
    jsPDF:        { unit: 'in', format: 'letter', orientation: 'portrait' }
  };

  return await html2pdf().set(opt).from(htmlString).output('blob');
}

window.generarFacturaDigital = async function() {
  if(!ventaActivaParaCompartir) return;
  const btnAction = document.querySelector('.fa-file-pdf').parentNode;
  const textoOriginal = btnAction.innerHTML;
  btnAction.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Abriendo Archivo...`;
  
  try {
    const pdfBlob = await generarBlobPDF(ventaActivaParaCompartir);
    const pdfUrl = URL.createObjectURL(pdfBlob);
    window.open(pdfUrl, '_blank');
  } catch (error) {
    if(window.Swal) Swal.fire({ icon: 'error', title: 'Error', text: 'Hubo un error abriendo la factura.', confirmButtonColor: '#ea580c' });
    else alert('Hubo un error abriendo la factura.');
  }
  
  btnAction.innerHTML = textoOriginal;
  cerrarModalCompartir();
}

window.enviarWhatsApp = async function() {
  if(!ventaActivaParaCompartir) return;
  
  const btnAction = document.getElementById('btn-wa-action');
  const textoOriginal = btnAction.innerHTML;
  btnAction.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Preparando archivo...`;
  
  const venta = ventaActivaParaCompartir;
  const nombreNegocio = document.getElementById('global-nombre-negocio').textContent || 'TecnoAldy';
  const nombreArchivo = `Factura_${venta.comprobante}.pdf`;

  try {
    const pdfBlob = await generarBlobPDF(venta);
    const file = new File([pdfBlob], nombreArchivo, { type: 'application/pdf' });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
        cerrarModalCompartir();
        await navigator.share({
            title: `Factura ${venta.comprobante}`,
            text: `Hola, te envío la factura de venta de *${nombreNegocio.toUpperCase()}*. ¡Gracias por tu compra!`,
            files: [file]
        });
    } else {
        if (window.Swal) Swal.fire({ icon: 'info', title: 'Descarga Iniciada', text: 'En PC el archivo se descargará, luego se abrirá WhatsApp para que lo adjuntes manualmente.', confirmButtonColor: '#25D366' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(pdfBlob);
        link.download = nombreArchivo;
        link.click();
        
        cerrarModalCompartir();
        enviarResumenTexto(venta);
    }
  } catch (error) {
    console.error("Error al fabricar el PDF o enviar Whatsapp:", error);
    cerrarModalCompartir();
    enviarResumenTexto(venta);
  }
  
  btnAction.innerHTML = textoOriginal;
}

function enviarResumenTexto(venta) {
  const nombreNegocio = document.getElementById('global-nombre-negocio').textContent || 'TecnoAldy';
  let clienteNombre = venta.cliente;
  if (venta.cliente.includes('(')) clienteNombre = venta.cliente.split(' (')[0];
  
  let texto = `Hola ${clienteNombre}, adjunto te envío la factura de tu compra en *${nombreNegocio.toUpperCase()}*.\n✨ _¡Gracias por preferirnos!_ 📱💻`;
  window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(texto)}`, '_blank');
}

function formatearMoneda(valor) {
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(valor);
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

// ====== LOGICA DE PIN DE DESBLOQUEO ======
if (!localStorage.getItem('pos_rol')) localStorage.setItem('pos_rol', 'cajero');

window.desbloquearAdmin = async function() {
  const { value: pin } = await Swal.fire({
    title: 'Acceso de Dueño',
    input: 'password',
    inputLabel: 'Ingresa tu PIN Maestro de 4 dígitos',
    inputPlaceholder: 'Por defecto: 1234',
    inputAttributes: { maxlength: 4, autocapitalize: 'off', autocorrect: 'off' },
    showCancelButton: true,
    confirmButtonText: 'Desbloquear',
    cancelButtonText: 'Cancelar',
    confirmButtonColor: '#10b981'
  });

  if (pin) {
    const perfilRef = ref(db, `negocios/${currentUID}/perfil/pin_admin`); 
    get(perfilRef).then(snap => {
      const pinReal = snap.exists() ? String(snap.val()) : "1234";
      if (pin === pinReal) {
        localStorage.setItem('pos_rol', 'admin');
        Swal.fire({ icon: 'success', title: 'Modo Dueño Activado', text: 'Tienes control total del sistema.', timer: 1500, showConfirmButton: false }).then(() => window.location.reload());
      } else {
        Swal.fire({ icon: 'error', title: 'PIN Incorrecto', text: 'El código ingresado no es válido.', confirmButtonColor: '#e53935' });
      }
    });
  }
}

window.bloquearCajero = function() {
  localStorage.setItem('pos_rol', 'cajero');
  window.location.reload();
}