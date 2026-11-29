import os
import traceback


def create_instance(c_instance):
    try:
        from .Nocturn import Nocturn
        return Nocturn(c_instance)
    except Exception:
        # Live hides script errors in its own log; keep a copy beside the script.
        try:
            log = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'nocturn_log.txt')
            with open(log, 'a') as f:
                f.write(traceback.format_exc() + '\n')
        except Exception:
            pass
        raise
