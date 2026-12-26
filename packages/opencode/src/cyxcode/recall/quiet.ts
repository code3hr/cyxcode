const events = ["uncaughtException", "unhandledRejection"] as const

/**
 * The model's runtime adds process-wide handlers that throw every error again. With them, an error
 * anywhere in CyxCode that would only be logged ends the program. Take them out once it has started.
 */
export async function quiet<T>(load: () => Promise<T>): Promise<T> {
  const before = events.map((name) => process.rawListeners(name))
  return load().finally(() =>
    events.forEach((name, i) =>
      process
        .rawListeners(name)
        // Something else may have added its own handler meanwhile; ours never throw
        .filter((item) => !before[i].includes(item) && String(item).includes("throw"))
        .forEach((item) => process.off(name, item as (...args: unknown[]) => void)),
    ),
  )
}
