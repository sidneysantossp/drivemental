(function configureDriveAstral(globalScope) {
  globalScope.DriveAstralRuntimeConfig = Object.freeze({
    environment: "production",
    release: "2026.08.21-f7-rc1",
    authMode: "supabase",
    publicAppUrl: "https://drivemental.vercel.app",
    supabaseUrl: "https://qgvlkpaociypyxduvsqm.supabase.co",
    supabasePublishableKey: "sb_publishable_1Lh5PLaeNXnD_6DFGa6H6A_yhqO0Ocs",
    billingMode: "external-checkout",
    paymentProvider: "hotmart",
    checkoutUrls: {
      essential: "",
      monthly: "",
    },
    analyticsMode: "disabled",
  });
})(window);
