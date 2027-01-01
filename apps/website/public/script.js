const root = document.documentElement;
const themeToggle = document.querySelector(".theme-toggle");
const filename = document.querySelector("#code-filename");
const tabs = [...document.querySelectorAll(".code-tab")];
const systemDark = matchMedia("(prefers-color-scheme: dark)");

let followsSystem = true;
try {
	followsSystem = (localStorage.getItem("vitepress-theme-appearance") ?? "auto") === "auto";
} catch {}

function syncThemeToggle() {
	themeToggle.setAttribute("aria-pressed", String(root.classList.contains("dark")));
}

function selectTab(selected) {
	for (const tab of tabs) {
		const isSelected = tab === selected;
		tab.classList.toggle("active", isSelected);
		tab.setAttribute("aria-selected", String(isSelected));
		tab.tabIndex = isSelected ? 0 : -1;
		document.getElementById(tab.getAttribute("aria-controls")).hidden = !isSelected;
	}

	filename.textContent = selected.dataset.filename;
}

themeToggle.addEventListener("click", () => {
	const isDark = root.classList.toggle("dark");
	followsSystem = false;
	try {
		localStorage.setItem("vitepress-theme-appearance", isDark ? "dark" : "light");
	} catch {}

	syncThemeToggle();
});

systemDark.addEventListener("change", (event) => {
	if (!followsSystem) {
		return;
	}

	root.classList.toggle("dark", event.matches);
	syncThemeToggle();
});

for (const [index, tab] of tabs.entries()) {
	tab.addEventListener("click", () => {
		selectTab(tab);
	});
	tab.addEventListener("keydown", (event) => {
		if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
			return;
		}

		event.preventDefault();
		const step = event.key === "ArrowRight" ? 1 : -1;
		const next = tabs[(index + step + tabs.length) % tabs.length];
		selectTab(next);
		next.focus();
	});
}

syncThemeToggle();
