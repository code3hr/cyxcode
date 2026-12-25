const stage = process.env.SST_STAGE || "dev"

export default {
  url: stage === "production" ? "https://cyxcode.cyxwiz.ai" : `https://${stage}.cyxcode.ai`,
  console: stage === "production" ? "https://opencode.ai/auth" : `https://${stage}.cyxcode.ai/auth`,
  email: "contact@cyxcode.ai",
  socialCard: "https://social-cards.sst.dev",
  github: "https://github.com/code3hr/cyxcode",
  discord: "https://github.com/code3hr/cyxcode/issues",
  headerLinks: [
    { name: "app.header.home", url: "/" },
    { name: "app.header.docs", url: "/docs/" },
  ],
}
