/** Database errors are for logs; shops get a sentence they can act on. */
export function friendlySaveError(message: string): string {
  if (/invalid regular expression/i.test(message)) {
    return 'Could not save: a known server problem blocks saving UPI IDs. It is fixed in the next server update.'
  }
  if (/schema cache|column .* does not exist/i.test(message)) {
    return 'This setting needs the next server update. Your other settings are unchanged.'
  }
  if (/violates check constraint/i.test(message)) return 'That value is not allowed. Please check it and try again.'
  if (/fetch|network/i.test(message)) return 'No connection. Please check the internet and try again.'
  return 'Could not save. Please try again.'
}
