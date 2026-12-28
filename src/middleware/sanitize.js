// Safe recursive NoSQL operator sanitizer ($ prefixed keys and dotted keys)
function stripUnsafeKeys(value) {
  if (Array.isArray(value)) {
    return value.map(stripUnsafeKeys)
  }
  if (value && typeof value === 'object') {
    const clean = {}
    for (const key of Object.keys(value)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue
      }
      clean[key] = stripUnsafeKeys(value[key])
    }
    return clean
  }
  return value
}

export function sanitizeRequest(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = stripUnsafeKeys(req.body)
  }
  if (req.params && typeof req.params === 'object') {
    req.params = stripUnsafeKeys(req.params)
  }
  if (req.query && typeof req.query === 'object') {
    req.query = stripUnsafeKeys(req.query)
  }
  next()
}

