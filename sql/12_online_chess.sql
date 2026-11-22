USE chess_scratch;

-- 1. Online chess rooms
CREATE TABLE online_room (
    room_id VARCHAR(40) PRIMARY KEY,
    room_type ENUM('CASUAL', 'TOURNAMENT') NOT NULL,
    game_id INT UNIQUE DEFAULT NULL,
    created_by INT NOT NULL,
    password_hash VARCHAR(255) DEFAULT NULL,

    white_player_id INT DEFAULT NULL,
    black_player_id INT DEFAULT NULL,

    status ENUM(
        'WAITING', 'READY', 'IN_PROGRESS',
        'COMPLETED', 'CANCELLED', 'EXPIRED'
    ) DEFAULT 'WAITING',

    initial_time_seconds INT NOT NULL DEFAULT 600,
    increment_seconds INT NOT NULL DEFAULT 0,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME DEFAULT NULL,

    FOREIGN KEY (game_id) REFERENCES game(game_id),
    FOREIGN KEY (created_by) REFERENCES app_user(user_id),
    FOREIGN KEY (white_player_id) REFERENCES player(player_id),
    FOREIGN KEY (black_player_id) REFERENCES player(player_id),

    CHECK (
        (room_type = 'CASUAL'
         AND game_id IS NULL
         AND password_hash IS NOT NULL)
        OR
        (room_type = 'TOURNAMENT'
         AND game_id IS NOT NULL
         AND white_player_id IS NOT NULL
         AND black_player_id IS NOT NULL)
    ),

    CHECK (white_player_id <> black_player_id),
    CHECK (initial_time_seconds > 0),
    CHECK (increment_seconds >= 0)
);


-- 2. Online match state and results
CREATE TABLE online_match (
    match_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    room_id VARCHAR(40) NOT NULL UNIQUE,

    white_player_id INT NOT NULL,
    black_player_id INT NOT NULL,

    status ENUM(
        'IN_PROGRESS', 'COMPLETED', 'ABORTED'
    ) DEFAULT 'IN_PROGRESS',

    outcome ENUM('WHITE', 'BLACK', 'DRAW') DEFAULT NULL,

    end_reason ENUM(
        'CHECKMATE', 'RESIGNATION', 'TIMEOUT',
        'STALEMATE', 'DRAW_AGREEMENT',
        'THREEFOLD_REPETITION',
        'INSUFFICIENT_MATERIAL',
        'FIFTY_MOVE_RULE',
        'FIVEFOLD_REPETITION',
        'SEVENTY_FIVE_MOVE_RULE',
        'WALKOVER', 'ABORTED'
    ) DEFAULT NULL,

    current_fen VARCHAR(255) NOT NULL,
    pgn LONGTEXT,

    white_time_ms BIGINT NOT NULL,
    black_time_ms BIGINT NOT NULL,

    active_color ENUM('WHITE', 'BLACK') DEFAULT 'WHITE',
    clock_updated_at DATETIME(3) DEFAULT NULL,

    result_synced BOOLEAN NOT NULL DEFAULT FALSE,

    started_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    ended_at DATETIME(3) DEFAULT NULL,

    FOREIGN KEY (room_id) REFERENCES online_room(room_id),
    FOREIGN KEY (white_player_id) REFERENCES player(player_id),
    FOREIGN KEY (black_player_id) REFERENCES player(player_id),

    CHECK (white_player_id <> black_player_id),
    CHECK (white_time_ms >= 0),
    CHECK (black_time_ms >= 0)
);


-- 3. Chess move history
CREATE TABLE chess_move (
    move_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    match_id BIGINT NOT NULL,
    player_id INT NOT NULL,

    ply_no INT NOT NULL,
    from_square CHAR(2) NOT NULL,
    to_square CHAR(2) NOT NULL,

    san VARCHAR(20) NOT NULL,
    promotion ENUM('q', 'r', 'b', 'n') DEFAULT NULL,

    fen_after VARCHAR(255) NOT NULL,
    time_remaining_ms BIGINT NOT NULL,

    played_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),

    FOREIGN KEY (match_id) REFERENCES online_match(match_id),
    FOREIGN KEY (player_id) REFERENCES player(player_id),

    UNIQUE KEY uq_match_ply (match_id, ply_no),

    CHECK (ply_no > 0),
    CHECK (time_remaining_ms >= 0)
);