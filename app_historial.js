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

let currentUID = null;
let initialLoad = true;
let historialVentas = []; // Array que guardará las ventas descargadas de Firebase

// Configurar fecha del input (Filtro) por defecto al día de hoy
const inputFecha = document.getElementById('filtro-fecha');
inputFecha.value = new Date().toISOString().split('T')[0];

setPersistence(auth, browserLocalPersistence).then(() => {
  onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUID = user.uid;
      initialLoad = false;
      cargarHistorial();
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

function cargarHistorial() {
  const historialRef = ref(db, `negocios/${currentUID}/historial`);
  
  onValue(historialRef, (snapshot) => {
    historialVentas = [];
    if (snapshot.exists()) {
      const data = snapshot.val();
      for (const key in data) {
        historialVentas.push({ id: key, ...data[key] });
      }
      // Ordenamos para que las ventas más recientes aparezcan arriba
      historialVentas.sort((a, b) => new Date(b.fecha_hora) - new Date(a.fecha_hora));
    }
    renderizarTablaYCuadre();
  });
}

function renderizarTablaYCuadre() {
  const fechaSeleccionada = document.getElementById('filtro-fecha').value;
  const tabla = document.getElementById('tabla-historial');
  tabla.innerHTML = '';
  
  let totalCaja = 0;
  let contadorComprobantes = 0;

  // Filtramos las ventas para que solo muestre las del día seleccionado en el calendario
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
          <button class="btn-reimprimir" onclick="reimprimirVenta('${venta.id}')"><i class="fas fa-print"></i> Reimprimir</button>
        </td>
      `;
      tabla.appendChild(tr);
    });
  }

  // Actualizamos los números grandes del cuadre de caja
  document.getElementById('total-caja-hoy').textContent = formatearMoneda(totalCaja);
  document.getElementById('total-comprobantes-hoy').textContent = contadorComprobantes;
}

// Escuchar cambios en el calendario para recalcular
inputFecha.addEventListener('change', renderizarTablaYCuadre);

// Función global para reimprimir un comprobante antiguo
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

function formatearMoneda(valor) {
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(valor);
}

window.cerrarSesion = function(e) {
  if(e) e.preventDefault();
  signOut(auth).then(() => {
    window.location.replace('index.html');
  });
}