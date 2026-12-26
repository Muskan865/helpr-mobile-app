import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../services/api_service.dart';

/// A user's photo, loaded separately so it never holds up the screen.
/// Shows [placeholder] while loading or when there is no photo.
class ProfileAvatar extends StatefulWidget {
  final int userId;
  final double radius;
  final Color? backgroundColor;
  final Widget placeholder;

  const ProfileAvatar({
    super.key,
    required this.userId,
    required this.radius,
    required this.placeholder,
    this.backgroundColor,
  });

  @override
  State<ProfileAvatar> createState() => _ProfileAvatarState();
}

class _ProfileAvatarState extends State<ProfileAvatar> {
  late Future<Uint8List?> _picture;

  @override
  void initState() {
    super.initState();
    _picture = ApiService.getProfilePicture(widget.userId);
  }

  @override
  void didUpdateWidget(ProfileAvatar oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.userId != widget.userId) {
      _picture = ApiService.getProfilePicture(widget.userId);
    }
  }

  @override
  Widget build(BuildContext context) {
    // Decode at display size; old photos can be several thousand pixels wide
    final pixels =
        (widget.radius * 2 * MediaQuery.devicePixelRatioOf(context)).round();

    return FutureBuilder<Uint8List?>(
      future: _picture,
      builder: (context, snapshot) {
        final bytes = snapshot.data;
        return CircleAvatar(
          radius: widget.radius,
          backgroundColor: widget.backgroundColor,
          foregroundImage: bytes == null
              ? null
              : ResizeImage(
                  MemoryImage(bytes),
                  width: pixels,
                  height: pixels,
                  policy: ResizeImagePolicy.fit,
                ),
          // An unreadable photo just leaves the placeholder showing
          onForegroundImageError: bytes == null ? null : (_, _) {},
          child: widget.placeholder,
        );
      },
    );
  }
}
