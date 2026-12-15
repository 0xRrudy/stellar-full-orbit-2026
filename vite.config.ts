import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  build: {
    assetsInlineLimit: 65536,
    rolldownOptions: {
      onLog(level, log, output) {
        // Client-only app. React server component directives are immaterial here.
        if (
          log.code === "MODULE_LEVEL_DIRECTIVE" &&
          log.message.includes("lucide-react")
        )
          return;
        output(level, log);
      },
    },
  },
});
