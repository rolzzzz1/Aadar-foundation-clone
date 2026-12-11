import logoAadarBundled from "assets/images/logos/logo-aadar.jpg";

const publicAsset = (path) => `${process.env.PUBLIC_URL || ""}${path}`;

/** Bundled URL first (build-hashed), public path as fallback for slow networks / cache misses. */
export const BRAND_LOGOS = {
  hindiWhite: {
    primary: logoAadarBundled,
    fallback: publicAsset("/assets/images/logos/logo-aadar.jpg"),
  },
  hindiYellow: {
    primary: logoAadarBundled,
    fallback: publicAsset("/assets/images/logos/logo-aadar.jpg"),
  },
  navbar: {
    primary: logoAadarBundled,
    fallback: publicAsset("/assets/images/logos/logo-aadar.jpg"),
  },
};

export { publicAsset };
