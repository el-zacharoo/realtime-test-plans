import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { adoPlugin } from "./vite/adoPlugin.mjs";

export default defineConfig({
    plugins: [react(), adoPlugin()],
});
