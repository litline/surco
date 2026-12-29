/** What Chrome says apart from the user agent. TypeScript does not know it */
interface IUserAgentData {
    getHighEntropyValues?(hints: string[]): Promise<{ platformVersion?: string }>;
}

/**
 * The Android of this device: 13, for example. Chrome writes 10 in the user agent of all of them, with a phone called K,
 * and only says the real one when it is asked. Nothing when it can not be known
 */
export async function androidVersion(navigator: Navigator): Promise<number | undefined> {
    const [, written, phone] = /Android (\d+)[^;)]*(?:; ([^;)]*))?/.exec(navigator.userAgent) ?? [];

    if (!written) {
        return undefined;
    }

    const { userAgentData } = navigator as { userAgentData?: IUserAgentData };
    const { platformVersion } =
        (await userAgentData?.getHighEntropyValues?.(['platformVersion']).catch(() => undefined)) ?? {};

    return Number.parseInt(platformVersion ?? '', 10) || (phone === 'K' ? undefined : Number(written));
}
