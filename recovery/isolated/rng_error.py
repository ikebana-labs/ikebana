# The native driver supplies only the public phase and failure category.
screen("RNG failed", "Stage " + str(rng_phase) + " / " + str(rng_error),
       "No sample retained", "Shutting down")
time.sleep_ms(8000)
