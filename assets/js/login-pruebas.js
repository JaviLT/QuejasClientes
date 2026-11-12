// Quejas de Clientes — acceso de PRUEBAS con usuario local (solo para validaciones).
// Los usuarios locales (comercial, calidad, cedis) los crea el administrador de la base de datos; no existe
// pantalla para crearlos desde la app. El usuario es el nombre corto ("calidad"); internamente es la cuenta
// "<usuario>@zx-procesos.local", que nunca se muestra en pantalla.
import { supabase } from './supabase-client.js';
import { pintarPie } from './auth-guard.js';
import { mostrarError, ocultarMensaje, redirigirSegunRol } from './login-comun.js';

pintarPie();

const form = document.getElementById('zx-form-local');
const btn = document.getElementById('zx-btn-entrar');
const DOMINIO_LOCAL = '@zx-procesos.local';

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  ocultarMensaje();
  const usuario = document.getElementById('zx-usuario').value.trim().toLowerCase();
  const clave = document.getElementById('zx-clave').value;
  if (!usuario || !clave) return;

  btn.disabled = true;
  btn.textContent = 'Entrando…';
  // Solo se aceptan cuentas locales: este formulario no sirve para cuentas de Microsoft.
  const correo = usuario.endsWith(DOMINIO_LOCAL) ? usuario : usuario.replace(/@.*$/, '') + DOMINIO_LOCAL;
  const { error } = await supabase.auth.signInWithPassword({ email: correo, password: clave });
  if (error) {
    btn.disabled = false;
    btn.textContent = 'Entrar';
    mostrarError('Usuario o contraseña incorrectos.');
    return;
  }
  const resultado = await redirigirSegunRol();
  if (resultado !== 'ok') {
    btn.disabled = false;
    btn.textContent = 'Entrar';
  }
});

// Si ya hay una sesión abierta, entra directo a su pantalla.
redirigirSegunRol();
