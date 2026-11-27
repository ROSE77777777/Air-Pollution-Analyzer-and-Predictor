import airnow_api
import fire_api
import merge_live_values
import open_metro_api


def main():

    fire_api.main()
    open_metro_api.main()
    airnow_api.main()
    merge_live_values.main()


if __name__ == "__main__":
    main()