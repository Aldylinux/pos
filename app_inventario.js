import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getDatabase, ref as dbRef, onValue, set, remove, push, get } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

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

// ======================== DETECTOR DE RED REAL ========================
const connectedRef = dbRef(db, ".info/connected");
onValue(connectedRef, (snap) => {
  if (typeof window.setNetworkBadge === 'function') {
    window.setNetworkBadge(snap.val() === true);
  }
});

let currentUID = null;
let initialLoad = true;
let productosInventario = []; 

// === MANEJO DE ROLES ===
if (!localStorage.getItem('pos_rol')) localStorage.setItem('pos_rol', 'cajero');
let currentRol = localStorage.getItem('pos_rol');

function actualizarUIPorRol() {
  const cajaCajero = document.getElementById('rol-cajero-box');
  const cajaAdmin = document.getElementById('rol-admin-box');
  if (currentRol === 'admin') {
    if(cajaCajero) cajaCajero.style.display = 'none';
    if(cajaAdmin) cajaAdmin.style.display = 'block';
  } else {
    if(cajaCajero) cajaCajero.style.display = 'block';
    if(cajaAdmin) cajaAdmin.style.display = 'none';
  }
}

// Verificamos si es admin antes de dejarlo ver los datos
function verificarAccesoInventario() {
  if (currentRol !== 'admin') {
    if (window.Swal) {
      Swal.fire({
        icon: 'error',
        title: 'Acceso Restringido',
        text: 'Solo el dueño del negocio puede acceder y modificar el inventario.',
        confirmButtonColor: '#e53935',
        allowOutsideClick: false
      }).then(() => {
        window.location.replace('pos'); 
      });
    } else {
      alert('Acceso Restringido: Solo el dueño puede ver el inventario.');
      window.location.replace('pos');
    }
  } else {
    // Si es admin, cargamos los datos
    cargarPerfilNegocio();
    cargarInventario();
  }
}

setPersistence(auth, browserLocalPersistence).then(() => {
  onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUID = user.uid;
      initialLoad = false;
      
      const correoUsuarioSpan = document.getElementById('global-correo-usuario');
      if(correoUsuarioSpan) correoUsuarioSpan.textContent = user.email;
      
      actualizarUIPorRol();
      verificarAccesoInventario();
      
    } else {
      if (!initialLoad) {
          window.location.replace('/');
      } else {
        setTimeout(() => {
            if(!auth.currentUser) window.location.replace('/');
        }, 1000);
      }
    }
  });
}).catch((error) => console.error("Error persistencia:", error));

function cargarPerfilNegocio() {
  const negocioRef = dbRef(db, `negocios/${currentUID}/perfil`);
  onValue(negocioRef, (snapshot) => {
    if (snapshot.exists()) {
      const datos = snapshot.val();
      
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
}

function cargarInventario() {
  const inventarioRef = dbRef(db, `negocios/${currentUID}/inventario`);
  
  onValue(inventarioRef, (snapshot) => {
    const tabla = document.getElementById('tabla-inventario');
    tabla.innerHTML = '';
    productosInventario = []; 
    
    if (snapshot.exists()) {
      const productos = snapshot.val();
      for (const key in productos) {
        const prod = productos[key];
        productosInventario.push(prod); 
        
        const tr = document.createElement('tr');
        const stockColor = prod.stock <= 5 ? '#e53935' : '#2e7d32';
        
        const imgHtml = prod.imagen 
          ? `<img src="${prod.imagen}" class="img-thumb">` 
          : `<div class="img-thumb" style="display:inline-flex; align-items:center; justify-content:center; background:#f1f5f9;"><i class="fas fa-box" style="color:#a0aec0;"></i></div>`;
        
        tr.innerHTML = `
          <td>${prod.codigo}</td>
          <td>${imgHtml} ${prod.nombre}</td>
          <td>${prod.categoria}</td>
          <td>
            <span style="color: #718096; font-size: 12px;">E: ${formatearMoneda(prod.costo || 0)}</span><br>
            <span style="color: #d32f2f; font-weight: bold;">V: ${formatearMoneda(prod.precio)}</span>
          </td>
          <td><span style="color: ${stockColor}; font-weight: bold;">${prod.stock} un.</span></td>
          <td>
            <button class="btn-action edit" onclick="editarProducto('${key}')" title="Editar"><i class="fas fa-edit"></i></button>
            <button class="btn-action delete" onclick="eliminarProducto('${key}')" title="Eliminar"><i class="fas fa-trash-alt"></i></button>
          </td>
        `;
        tabla.appendChild(tr);
      }
    } else {
      tabla.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #718096; padding: 30px;">No hay productos registrados en el inventario.</td></tr>`;
    }
  });
}

function generarSiguienteSKU() {
  if (productosInventario.length === 0) return "001";
  let maxSKU = 0;
  productosInventario.forEach(p => {
    const num = parseInt(p.codigo, 10);
    if (!isNaN(num) && num > maxSKU) maxSKU = num;
  });
  return (maxSKU + 1).toString().padStart(3, '0');
}

['prod-precio', 'prod-costo'].forEach(id => {
  document.getElementById(id).addEventListener('input', function(e) {
    let valor = this.value.replace(/\D/g, '');
    if (valor !== '') this.value = new Intl.NumberFormat('es-CO').format(valor);
  });
});

document.getElementById('prod-imagen').addEventListener('change', function(e) {
  const file = e.target.files[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = function(event) {
      document.getElementById('img-preview').src = event.target.result;
      document.getElementById('preview-container').style.display = 'block';
    }
    reader.readAsDataURL(file);
  } else {
    document.getElementById('preview-container').style.display = 'none';
  }
});

window.abrirModal = function() {
  document.getElementById('form-producto').reset();
  document.getElementById('prod-id').value = ''; 
  document.getElementById('prod-imagen-url').value = ''; 
  document.getElementById('preview-container').style.display = 'none';
  document.getElementById('img-preview').src = '';
  document.getElementById('prod-codigo').value = generarSiguienteSKU();
  document.getElementById('modal-titulo').textContent = 'Nuevo Producto';
  document.getElementById('modal-producto').style.display = 'flex';
  const btnGuardar = document.querySelector('.btn-guardar');
  btnGuardar.textContent = "Guardar Producto";
  btnGuardar.disabled = false;
}

window.cerrarModal = function() {
  document.getElementById('modal-producto').style.display = 'none';
}

function comprimirImagen(archivo) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(archivo);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 300; 
        const MAX_HEIGHT = 300;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > MAX_WIDTH) { height *= MAX_WIDTH / width; width = MAX_WIDTH; }
        } else {
          if (height > MAX_HEIGHT) { width *= MAX_HEIGHT / height; height = MAX_HEIGHT; }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = (error) => reject(error);
    };
    reader.onerror = (error) => reject(error);
  });
}

document.getElementById('form-producto').addEventListener('submit', async (e) => {
  e.preventDefault();
  
  if (!navigator.onLine) {
    if (window.Swal) Swal.fire({ icon: 'error', title: 'Sin conexión', text: 'No puedes guardar productos sin conexión a internet.', confirmButtonColor: '#e53935' });
    else alert('No puedes guardar productos sin conexión a internet.');
    return;
  }

  const btnGuardar = document.querySelector('.btn-guardar');
  btnGuardar.textContent = "Guardando...";
  btnGuardar.disabled = true;

  const id = document.getElementById('prod-id').value;
  let imagenBase64 = document.getElementById('prod-imagen-url').value; 
  const imgInput = document.getElementById('prod-imagen');
  const archivoImagen = imgInput && imgInput.files.length > 0 ? imgInput.files[0] : null;

  try {
    if (archivoImagen) imagenBase64 = await comprimirImagen(archivoImagen);
    const precioNumerico = Number(document.getElementById('prod-precio').value.replace(/\D/g, ''));
    const costoNumerico = Number(document.getElementById('prod-costo').value.replace(/\D/g, ''));

    const nuevoProducto = {
      codigo: document.getElementById('prod-codigo').value,
      nombre: document.getElementById('prod-nombre').value,
      categoria: document.getElementById('prod-categoria').value,
      costo: costoNumerico,
      precio: precioNumerico,
      stock: Number(document.getElementById('prod-stock').value),
      imagen: imagenBase64 || "" 
    };

    if (id) {
      await set(dbRef(db, `negocios/${currentUID}/inventario/${id}`), nuevoProducto);
    } else {
      await push(dbRef(db, `negocios/${currentUID}/inventario`), nuevoProducto);
    }
    
    cerrarModal();
    
    if (window.Swal) Swal.fire({ icon: 'success', title: '¡Guardado!', text: 'El producto se guardó correctamente.', showConfirmButton: false, timer: 1500 });
    else alert('El producto se guardó correctamente.');

  } catch (error) {
    console.error("Error al guardar:", error);
    if (window.Swal) Swal.fire({ icon: 'error', title: 'Error', text: 'Hubo un error al guardar el producto.', confirmButtonColor: '#e53935' });
    else alert('Hubo un error al guardar el producto.');
  } finally {
    btnGuardar.textContent = "Guardar Producto";
    btnGuardar.disabled = false;
  }
});

window.editarProducto = function(key) {
  const productoRef = dbRef(db, `negocios/${currentUID}/inventario/${key}`);
  onValue(productoRef, (snapshot) => {
    if (snapshot.exists()) {
      const prod = snapshot.val();
      document.getElementById('prod-id').value = key;
      document.getElementById('prod-codigo').value = prod.codigo;
      document.getElementById('prod-nombre').value = prod.nombre;
      document.getElementById('prod-categoria').value = prod.categoria;
      document.getElementById('prod-costo').value = new Intl.NumberFormat('es-CO').format(prod.costo || 0);
      document.getElementById('prod-precio').value = new Intl.NumberFormat('es-CO').format(prod.precio);
      document.getElementById('prod-stock').value = prod.stock;
      if(document.getElementById('prod-imagen')) document.getElementById('prod-imagen').value = ''; 
      document.getElementById('prod-imagen-url').value = prod.imagen || "";
      
      if (prod.imagen) {
        document.getElementById('img-preview').src = prod.imagen;
        document.getElementById('preview-container').style.display = 'block';
      } else {
        document.getElementById('preview-container').style.display = 'none';
        document.getElementById('img-preview').src = '';
      }
      
      document.getElementById('modal-titulo').textContent = 'Editar Producto';
      document.getElementById('modal-producto').style.display = 'flex';
    }
  }, { onlyOnce: true });
}

window.eliminarProducto = function(key) {
  if (window.Swal) {
    Swal.fire({
      title: '¿Estás seguro?',
      text: "Vas a eliminar este producto permanentemente.",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e53935',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        remove(dbRef(db, `negocios/${currentUID}/inventario/${key}`));
        Swal.fire({ icon: 'success', title: '¡Eliminado!', text: 'El producto ha sido eliminado.', showConfirmButton: false, timer: 1500 });
      }
    });
  } else {
    if(confirm('¿Vas a eliminar este producto permanentemente?')) {
       remove(dbRef(db, `negocios/${currentUID}/inventario/${key}`));
    }
  }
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
    if (confirm('¿Seguro que deseas cerrar sesión?')) {
        signOut(auth).then(() => window.location.replace('/'));
    }
  }
}

window.activarCamara = function() {
  const input = document.getElementById('prod-imagen');
  input.setAttribute('capture', 'environment'); 
  input.click();
}

window.activarGaleria = function() {
  const input = document.getElementById('prod-imagen');
  input.removeAttribute('capture');
  input.click();
}

// ====== LOGICA DE PIN DE DESBLOQUEO ======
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
    const perfilRef = dbRef(db, `negocios/${currentUID}/perfil/pin_admin`); 
    get(perfilRef).then(snap => {
      const pinReal = snap.exists() ? String(snap.val()) : "1234";
      if (pin === pinReal) {
        localStorage.setItem('pos_rol', 'admin');
        currentRol = 'admin'; // Actualiza variable global de inmediato
        Swal.fire({ icon: 'success', title: 'Modo Dueño Activado', text: 'Tienes control total del sistema.', timer: 1500, showConfirmButton: false }).then(() => {
            actualizarUIPorRol();
            cargarPerfilNegocio(); // Carga la interfaz de inventario
            cargarInventario();
        });
      } else {
        Swal.fire({ icon: 'error', title: 'PIN Incorrecto', text: 'El código ingresado no es válido.', confirmButtonColor: '#e53935' });
      }
    });
  }
}

window.bloquearCajero = function() {
  localStorage.setItem('pos_rol', 'cajero');
  window.location.replace('pos'); // El cajero no debe estar aquí, chao chao
}