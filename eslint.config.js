import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "target", "src-tauri"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
