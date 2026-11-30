import powder_atlas


def test_version_is_a_string() -> None:
    assert isinstance(powder_atlas.__version__, str)
    assert powder_atlas.__version__ == "0.0.1"
