import { browserApi } from './browser-api';

type StripKeyPrefix<P extends string, K extends string> = K extends `${P}_${infer Suffix}`
	? Suffix
	: never;

export type MessageKey = keyof typeof import('../../_locales/en/messages.json');

export type Messages = Record<
	MessageKey,
	{
		message: string;
		description?: string;
		placeholders?: Record<
			string,
			{
				content: string;
				example?: string;
			}
		>;
	}
>;

export type Locale = {
	label: string;
	messages: Messages;
};

export type Locales = Record<string, Locale>;

let storedMessages: Messages | null = null;
let initPromise: Promise<void> | null = null;

/** Language of the messages actually loaded for the page's dialogs. */
export async function getDialogLanguage(): Promise<string | undefined> {
	await waitForI18n();
	return storedMessages?.locale_directory?.message.split('_')[0];
}

/**
 * Initialize i18n by storing messages locally.
 * Primarily intended for page contexts where {@link browserApi} is not available.
 */
export async function initI18n(fetchMessagesFn: () => Promise<Messages>): Promise<void> {
	if (storedMessages) return;
	if (initPromise) return initPromise;

	initPromise = (async () => {
		if (browserApi?.i18n) {
			storedMessages = await getAllMessages();
		} else {
			storedMessages = await fetchMessagesFn();
		}
	})();

	return initPromise;
}

/**
 * Ensures that i18n has been initialized before proceeding.
 * Primarily intended for page contexts where {@link browserApi} is not available.
 */
export function waitForI18n(): Promise<void> {
	return initPromise ?? Promise.resolve();
}

/**
 * Get a localized message.
 *
 * If {@link browserApi} is not available, it falls back to a local store, which needs
 * to be initialized with {@link initI18n}.
 */
export function getMessage(key: MessageKey, substitutions?: string | string[]): string {
	if (browserApi?.i18n?.getMessage) {
		const res = browserApi.i18n.getMessage(key, substitutions);
		if (res) return res;
	}

	const entry = storedMessages?.[key];
	if (entry?.message) {
		let result = entry.message;

		if (entry.placeholders) {
			for (const [name, placeholder] of Object.entries(entry.placeholders)) {
				const pattern = new RegExp(`\\$${name}\\$`, 'gi');
				result = result.replace(pattern, placeholder.content);
			}
		}

		if (substitutions) {
			const subs = Array.isArray(substitutions) ? substitutions : [substitutions];
			for (const [i, sub] of subs.entries()) {
				result = result.replace(`$${i + 1}`, sub);
			}
		}

		return result;
	}

	return key;
}

/**
 * Create a prefixed getMessage function.
 *
 * @example ```
 * const t = getMessageGroup('ui_popup');
 * t('title') // "Wallet Companion"
 * // is the same as
 * getMessage('ui_popup_title') // "Wallet Companion"
 * ```
 */
export function getMessageGroup<P extends string>(prefix: P) {
	return <K extends StripKeyPrefix<P, MessageKey>>(
		key: K,
		substitutions?: string | string[],
	): string => {
		return getMessage(`${prefix}_${key}` as MessageKey, substitutions);
	};
}

/**
 * Get all messages for the current locale (set by the browser).
 * Intended for content script contexts where {@link browserApi} is available.
 */
export async function getAllMessages(): Promise<Messages> {
	if (!browserApi?.i18n) throw new Error('No browserApi.i18n available');

	// Let the browser resolve regional directories (e.g. pt_PT) and its fallback locale.
	const locale = browserApi.i18n.getMessage('locale_directory') || 'en';
	for (const directory of new Set([locale, 'en'])) {
		try {
			const res = await fetch(browserApi.runtime.getURL(`_locales/${directory}/messages.json`));
			if (res.ok) return await res.json();
		} catch {
			// A missing or unreadable translation should still allow the English dialogs.
		}
	}
	throw new Error(`Failed to load locale files for ${locale} and fallback en`);
}
