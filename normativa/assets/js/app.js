document.addEventListener("DOMContentLoaded", () => {
    const sidebar = document.querySelector(".sidebar");
    const menuToggle = document.getElementById("menuToggle");

    if (sidebar && menuToggle) {
        menuToggle.addEventListener("click", () => {
            const isOpen = sidebar.classList.toggle("active");
            menuToggle.setAttribute("aria-expanded", String(isOpen));
            menuToggle.setAttribute("aria-label", isOpen ? "Cerrar menú" : "Abrir menú");
        });

        document.addEventListener("click", (event) => {
            if (
                sidebar.classList.contains("active") &&
                !sidebar.contains(event.target) &&
                !menuToggle.contains(event.target)
            ) {
                sidebar.classList.remove("active");
                menuToggle.setAttribute("aria-expanded", "false");
                menuToggle.setAttribute("aria-label", "Abrir menú");
            }
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                sidebar.classList.remove("active");
                menuToggle.setAttribute("aria-expanded", "false");
                menuToggle.setAttribute("aria-label", "Abrir menú");
            }
        });
    }

    const modulesNav = document.getElementById("modulesNav");
    const modulesToggle = modulesNav?.querySelector(".modules-toggle");
    const modulesList = document.getElementById("modulesList");

    if (modulesNav && modulesToggle && modulesList) {
        const closeModules = () => {
            modulesList.hidden = true;
            modulesNav.classList.remove("open");
            modulesToggle.setAttribute("aria-expanded", "false");
        };

        modulesToggle.addEventListener("click", (event) => {
            event.stopPropagation();
            const isOpen = !modulesList.hidden;
            modulesList.hidden = isOpen;
            modulesNav.classList.toggle("open", !isOpen);
            modulesToggle.setAttribute("aria-expanded", String(!isOpen));
        });

        document.addEventListener("click", (event) => {
            if (!modulesNav.contains(event.target)) {
                closeModules();
            }
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                closeModules();
            }
        });
    }

    document.querySelectorAll(".collapsible").forEach((button) => {
        const panel = button.nextElementSibling;
        if (!panel || !panel.classList.contains("content-collapsible")) {
            return;
        }

        panel.hidden = true;
        button.setAttribute("aria-expanded", "false");
        button.addEventListener("click", () => {
            const isOpen = !panel.hidden;
            panel.hidden = isOpen;
            button.classList.toggle("active", !isOpen);
            button.setAttribute("aria-expanded", String(!isOpen));
        });
    });

    const searchInput = document.getElementById("searchInput");
    if (searchInput) {
        const sections = document.querySelectorAll("main.content > section");

        searchInput.addEventListener("input", () => {
            const query = searchInput.value.trim().toLocaleLowerCase();
            sections.forEach((section) => {
                section.hidden =
                    query !== "" &&
                    !section.textContent.toLocaleLowerCase().includes(query);
            });
        });
    }
});
