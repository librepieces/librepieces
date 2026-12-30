export const chatVisibilityHelper = {
    resolveChatEnabledForUser({ platform, isEmbedded }: { platform: { plan: { chatEnabled: boolean } }, isEmbedded: boolean }): boolean {
        return platform.plan.chatEnabled && !isEmbedded
    },
}
