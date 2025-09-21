import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#f5faff",
          100: "#e5f3ff",
          200: "#c7e4ff",
          300: "#96ccff",
          400: "#5fadef",
          500: "#2f8be0",
          600: "#166fc2",
          700: "#12579a",
          800: "#12467a",
          900: "#133b65",
        },
      },
    },
  },
  plugins: [],
};

export default config;