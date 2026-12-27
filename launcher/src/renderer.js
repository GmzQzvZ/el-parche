
const playButton = document.getElementById("play");
const discordButton = document.getElementById("discord");
const websiteButton = document.getElementById("website");
const feedback = document.getElementById("feedback");
const appStatusElements = document.querySelectorAll("[data-app-status]");
let checkingAppStatus = false;

function renderAppStatuses(statuses) {
  appStatusElements.forEach((element) => {
    const isRunning = statuses[element.dataset.appStatus];
    element.dataset.state = isRunning ? "running" : "stopped";
    element.querySelector("[data-app-status-text]").textContent =
      isRunning ? "ABIERTO" : "CERRADO";
  });
}

async function refreshAppStatuses() {
  if (checkingAppStatus) {
    return;
  }

  checkingAppStatus = true;

  try {
    const statuses = await window.launcher.getAppStatus();
    renderAppStatuses(statuses);
  } catch (error) {
    appStatusElements.forEach((element) => {
      element.dataset.state = "error";
      element.querySelector("[data-app-status-text]").textContent = "SIN DATOS";
    });
  } finally {
    checkingAppStatus = false;
  }
}

refreshAppStatuses();
window.setInterval(refreshAppStatuses, 5000);

playButton.addEventListener("click", async () => {

  feedback.textContent = "Comprobando que Discord y Steam estén abiertos...";

  playButton.disabled = true;

  try {

    const result = await window.launcher.play();
    renderAppStatuses(result.appStatuses);

    if (!result.ok) {
      feedback.textContent =
        `Abre ${result.missingApps.join(" y ")} antes de conectarte.`;
      return;
    }

    feedback.textContent =
      "Se solicitó abrir FiveM. Comprueba que esté instalado.";

  } catch (error) {

    feedback.textContent =
      "No se pudieron comprobar las aplicaciones o iniciar la conexión.";

  } finally {

    playButton.disabled = false;

  }

});

discordButton.addEventListener("click", () => {
  window.launcher.discord();
});

websiteButton.addEventListener("click", async () => {
  try {
    await window.launcher.website();
    feedback.textContent = "Abriendo el sitio oficial de El Parche.";
  } catch (error) {
    feedback.textContent = "No se pudo abrir el sitio oficial.";
  }
});
